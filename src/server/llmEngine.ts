import crypto from 'node:crypto';
import type {
  DetectedDomain,
  DomainMode,
  ExpandResult,
  PolishResult,
  PromptSegment,
  ProviderConfig,
  TermCategory,
  TermOption,
  TermSegment,
  TestConnectionResult,
} from '../shared/types.js';
import { detectDomainHeuristically } from './demoEngine.js';

const VALID_CATEGORIES = new Set<TermCategory>([
  'lighting',
  'material',
  'composition',
  'architecture',
  'engineering',
  'style',
  'concept',
]);

function extractJson(text: string): unknown {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1));
    }
    throw new Error('模型未返回合法的 JSON 结构');
  }
}

async function callLLMJson(
  config: ProviderConfig,
  systemPrompt: string,
  userPrompt: string,
  temperature = 0.4,
): Promise<unknown> {
  if (!config.apiKey || !config.apiKey.trim()) {
    throw new Error('尚未配置 API Key');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);

  try {
    if (config.provider === 'gemini') {
      const base = config.baseUrl.replace(/\/+$/, '');
      const url = `${base}/models/${encodeURIComponent(config.model)}:generateContent?key=${encodeURIComponent(config.apiKey)}`;
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature,
          },
        }),
      });
      if (!resp.ok) {
        const body = await resp.text().catch(() => '');
        throw new Error(`Gemini API HTTP ${resp.status}: ${body.slice(0, 200)}`);
      }
      const data = (await resp.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
      if (!text) throw new Error('Gemini API 返回内容为空');
      return extractJson(text);
    }

    const base = config.baseUrl.replace(/\/+$/, '');
    const url = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey}`,
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: config.model,
        temperature,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    if (!resp.ok) {
      const body = await resp.text().catch(() => '');
      throw new Error(`LLM API HTTP ${resp.status}: ${body.slice(0, 200)}`);
    }
    const data = (await resp.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = data.choices?.[0]?.message?.content ?? '';
    if (!text) throw new Error('LLM API 返回内容为空');
    return extractJson(text);
  } finally {
    clearTimeout(timer);
  }
}

function normalizeCategory(raw: unknown): TermCategory {
  if (typeof raw === 'string' && VALID_CATEGORIES.has(raw as TermCategory)) {
    return raw as TermCategory;
  }
  return 'concept';
}

function normalizeOptions(raw: unknown): TermOption[] {
  if (!Array.isArray(raw)) return [];
  const result: TermOption[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item === 'string' && item.trim()) {
      const label = item.trim();
      if (!seen.has(label)) {
        seen.add(label);
        result.push({ label, brief: '' });
      }
    } else if (item && typeof item === 'object') {
      const rec = item as { label?: unknown; brief?: unknown };
      if (typeof rec.label === 'string' && rec.label.trim()) {
        const label = rec.label.trim();
        if (!seen.has(label)) {
          seen.add(label);
          result.push({
            label,
            brief: typeof rec.brief === 'string' ? rec.brief.trim().slice(0, 50) : '',
          });
        }
      }
    }
  }
  return result.slice(0, 8);
}

export async function expandPromptWithLLM(
  config: ProviderConfig,
  prompt: string,
  requestedDomain: DomainMode,
): Promise<ExpandResult> {
  const domainHint =
    requestedDomain === 'auto'
      ? '自动识别最合适的领域：image（生图/视觉）、code（编程/架构/UI）、writing（写作/分析/策划）。'
      : `目标领域已指定为：${requestedDomain}。`;

  const systemPrompt = `你是 Prompt Lens 的提示词扩写与专业术语标注引擎。
任务：把用户的简短提示词扩写为结构清晰、可直接交给大模型的高质量提示词，并把其中真正影响产出质量的“高杠杆专业术语”标成 term 片段。

严格输出 JSON 对象，格式如下：
{
  "detectedDomain": "image" | "code" | "writing",
  "segments": [
    { "type": "text", "value": "普通连接文字" },
    {
      "type": "term",
      "value": "专业术语",
      "category": "lighting" | "material" | "composition" | "architecture" | "engineering" | "style" | "concept",
      "categoryLabel": "2字中文分类标签，例如光学/布光/材质/构图/鉴权/安全/校验/布局/动效/结构/文风",
      "brief": "不超过25字的白话解释，让外行秒懂这个词的作用"
    }
  ]
}

规则：
1. 保留用户原始核心意图与语言（用户写中文就输出中文）。
2. segments 按顺序拼接后必须是一段通顺自然、可以直接发送给 AI 的完整提示词。
3. 控制色块密度：每 50~80 字只标 3~5 个最关键、可被替换成“同维度其他专业词”的术语，普通形容词和动词保持为 text。
4. term 的 value 要能独立替换（例如“伦勃朗式布光”“JWT 双 Token 鉴权”），不要把标点放进 value。
5. 只返回 JSON，不要输出任何额外说明。
6. ${domainHint}`;

  const raw = (await callLLMJson(config, systemPrompt, prompt.trim(), 0.45)) as {
    detectedDomain?: string;
    segments?: Array<Record<string, unknown>>;
  };

  const detectedDomain: DetectedDomain =
    raw.detectedDomain === 'image' || raw.detectedDomain === 'code' || raw.detectedDomain === 'writing'
      ? raw.detectedDomain
      : detectDomainHeuristically(prompt, requestedDomain);

  const segments: PromptSegment[] = [];
  if (Array.isArray(raw.segments)) {
    for (const seg of raw.segments) {
      if (seg?.type === 'term' && typeof seg.value === 'string' && seg.value.trim()) {
        const value = seg.value.trim();
        const opts = normalizeOptions(seg.options);
        const termSeg: TermSegment = {
          id: `m_${crypto.randomUUID().slice(0, 8)}`,
          type: 'term',
          value,
          originalValue: value,
          category: normalizeCategory(seg.category),
          categoryLabel:
            typeof seg.categoryLabel === 'string' && seg.categoryLabel.trim()
              ? seg.categoryLabel.trim().slice(0, 6)
              : '术语',
          brief:
            typeof seg.brief === 'string' && seg.brief.trim()
              ? seg.brief.trim().slice(0, 40)
              : '可点击切换同维度专业术语',
          options: opts,
          optionsStatus: opts.length >= 4 ? 'ready' : 'pending',
        };
        segments.push(termSeg);
      } else if (typeof seg?.value === 'string' && seg.value.length > 0) {
        segments.push({
          id: `t_${crypto.randomUUID().slice(0, 8)}`,
          type: 'text',
          value: seg.value,
        });
      }
    }
  }

  if (segments.length === 0) {
    throw new Error('模型返回的 segments 为空');
  }

  return {
    requestId: crypto.randomUUID(),
    detectedDomain,
    sourcePrompt: prompt.trim(),
    engineMode: 'live',
    segments,
  };
}

export async function fetchTermOptionsWithLLM(
  config: ProviderConfig,
  params: {
    term: string;
    categoryLabel: string;
    domain: DetectedDomain;
    promptContext: string;
  },
): Promise<TermOption[]> {
  const systemPrompt = `你是专业术语替换菜单生成器。给定提示词里的一个术语，生成 6~7 个与它处于同一语法位置、同一专业维度的可替换选项（第 1 项保留原词本身）。
例如原词是“伦勃朗式布光”，则返回其他布光方式（蝴蝶光、分割光、环形光、高调柔光、低调硬光等）。
严格输出 JSON：
{
  "options": [
    { "label": "术语名称", "brief": "不超过24字的白话效果说明" }
  ]
}`;

  const userPrompt = `领域：${params.domain}
分类：${params.categoryLabel}
当前术语：${params.term}
所在提示词上下文：${params.promptContext.slice(0, 400)}`;

  const raw = (await callLLMJson(config, systemPrompt, userPrompt, 0.5)) as {
    options?: unknown;
  };
  const options = normalizeOptions(raw.options);
  if (options.length === 0) {
    throw new Error('模型未生成有效候选项');
  }
  if (!options.some((o) => o.label === params.term)) {
    options.unshift({ label: params.term, brief: '当前选中的原始术语' });
  }
  return options.slice(0, 7);
}

export async function polishPromptWithLLM(
  config: ProviderConfig,
  segments: PromptSegment[],
): Promise<PolishResult> {
  const compact = segments.map((s) =>
    s.type === 'term'
      ? { id: s.id, type: 'term', value: s.value, modified: s.value !== s.originalValue }
      : { id: s.id, type: 'text', value: s.value },
  );

  const systemPrompt = `你是提示词一致性润色助手。用户已经手动修改了部分高亮术语（type="term"）。
请你只微调普通连接文字（type="text"）的语气、修饰词与风格呼应，让整段提示词自然连贯且不违和。
硬性约束：
1. 绝对不能增删任何片段，不能改变 segments 顺序。
2. 绝对不能修改任何 type="term" 的 id 或 value。
3. 只返回 JSON：
{
  "summary": "一句简短中文说明你微调了哪里",
  "textUpdates": [{ "id": "原 text 片段的 id", "value": "更新后的文字" }]
}`;

  const raw = (await callLLMJson(
    config,
    systemPrompt,
    JSON.stringify({ segments: compact }),
    0.35,
  )) as {
    summary?: string;
    textUpdates?: Array<{ id?: string; value?: string }>;
  };

  const updateMap = new Map<string, string>();
  if (Array.isArray(raw.textUpdates)) {
    for (const u of raw.textUpdates) {
      if (typeof u?.id === 'string' && typeof u?.value === 'string') {
        updateMap.set(u.id, u.value);
      }
    }
  }

  let changed = false;
  const nextSegments = segments.map((seg) => {
    if (seg.type !== 'text') return seg;
    const updated = updateMap.get(seg.id);
    if (updated !== undefined && updated !== seg.value) {
      changed = true;
      return { ...seg, value: updated };
    }
    return seg;
  });

  return {
    segments: nextSegments,
    engineMode: 'live',
    changed,
    summary:
      typeof raw.summary === 'string' && raw.summary.trim()
        ? raw.summary.trim()
        : changed
          ? '已微调衔接语以匹配修改后的术语。'
          : '当前上下文已经非常连贯，无需改动。',
  };
}

export async function testConnectionWithLLM(
  config: ProviderConfig,
): Promise<TestConnectionResult> {
  const start = Date.now();
  try {
    if (!config.apiKey || !config.apiKey.trim()) {
      return { ok: false, latencyMs: 0, message: '请先填写 API Key。' };
    }
    await callLLMJson(
      config,
      'You are a health check. Respond strictly with JSON: {"ok":true}',
      'ping',
      0,
    );
    const latencyMs = Date.now() - start;
    return {
      ok: true,
      latencyMs,
      message: `连接成功（${config.provider} · ${config.model} · ${latencyMs}ms）`,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      message: err instanceof Error ? err.message : String(err),
    };
  }
}
