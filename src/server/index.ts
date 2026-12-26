import fs from 'node:fs';
import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { z } from 'zod';
import type {
  DetectedDomain,
  DomainMode,
  ExpandResult,
  OpenPromptLensPayload,
  PromptSegment,
  TermCategory,
} from '../shared/types.js';
import {
  PRESET_EXAMPLES,
  detectDomainHeuristically,
  expandPromptDemo,
  fetchTermOptionsDemo,
  polishPromptDemo,
} from './demoEngine.js';
import {
  expandPromptWithLLM,
  fetchTermOptionsWithLLM,
  polishPromptWithLLM,
  testConnectionWithLLM,
} from './llmEngine.js';
import {
  getCachedTermOptions,
  getEffectiveMode,
  loadSettings,
  saveSettings,
  setCachedTermOptions,
  toMaskedSettings,
} from './storage.js';

const APP_URI = 'ui://prompt-lens/app.html';

const domainSchema = z.enum(['auto', 'image', 'code', 'writing']).optional();
const detectedDomainSchema = z.enum(['image', 'code', 'writing']);
const termCategorySchema = z.enum([
  'lighting',
  'material',
  'composition',
  'architecture',
  'engineering',
  'style',
  'concept',
]);

const segmentSchema = z.discriminatedUnion('type', [
  z.object({
    id: z.string(),
    type: z.literal('text'),
    value: z.string(),
  }),
  z.object({
    id: z.string(),
    type: z.literal('term'),
    value: z.string(),
    originalValue: z.string(),
    category: termCategorySchema,
    categoryLabel: z.string(),
    brief: z.string(),
    options: z.array(z.object({ label: z.string(), brief: z.string() })),
    optionsStatus: z.enum(['ready', 'pending']),
  }),
]);

function readAppHtml(): string {
  const candidates = [
    process.env.PROMPT_LENS_APP_HTML,
    path.join(__dirname, 'app.html'),
    path.join(process.cwd(), 'dist', 'app.html'),
  ].filter((p): p is string => Boolean(p));

  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        return fs.readFileSync(filePath, 'utf8');
      }
    } catch (err) {
      console.error(`[prompt-lens] Failed reading HTML from ${filePath}:`, err);
    }
  }
  return '<!doctype html><html><body><h1>Prompt Lens UI bundle not found</h1></body></html>';
}

function enrichWithCache(result: ExpandResult): ExpandResult {
  const segments = result.segments.map((seg) => {
    if (seg.type !== 'term') return seg;
    if (seg.optionsStatus === 'ready' && seg.options.length >= 4) {
      setCachedTermOptions(result.detectedDomain, seg.value, seg.options);
      return seg;
    }
    const cached = getCachedTermOptions(result.detectedDomain, seg.value);
    if (cached && cached.length > 0) {
      return {
        ...seg,
        options: cached,
        optionsStatus: 'ready' as const,
      };
    }
    return seg;
  });
  return { ...result, segments };
}

async function runExpand(prompt: string, requestedDomain: DomainMode): Promise<ExpandResult> {
  const { config } = loadSettings();
  const effectiveMode = getEffectiveMode(config);

  if (effectiveMode === 'live') {
    if (!config.apiKey || !config.apiKey.trim()) {
      const demo = expandPromptDemo(prompt, requestedDomain);
      return enrichWithCache({
        ...demo,
        warning: '已选择 Live 模式但尚未配置 API Key，已临时回退到离线 Demo 引擎。',
      });
    }
    try {
      const live = await expandPromptWithLLM(config, prompt, requestedDomain);
      return enrichWithCache(live);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('[prompt-lens] Live expand failed, falling back to demo:', msg);
      const demo = expandPromptDemo(prompt, requestedDomain);
      return enrichWithCache({
        ...demo,
        warning: `Live API 调用失败（${msg}），已自动回退到离线 Demo 引擎。`,
      });
    }
  }

  return enrichWithCache(expandPromptDemo(prompt, requestedDomain));
}

function assemblePlainText(segments: PromptSegment[]): string {
  return segments.map((s) => s.value).join('');
}

const server = new McpServer({
  name: 'prompt-lens',
  version: '0.1.0',
});

// UI Resource (read dynamically so rebuilds apply on reopen)
server.registerResource(
  '语镜 · Prompt Lens App',
  APP_URI,
  {
    description: 'Interactive 语镜 (Prompt Lens) workbench UI',
    mimeType: RESOURCE_MIME_TYPE,
    _meta: {
      ui: {
        prefersBorder: false,
      },
    },
  },
  async () => ({
    contents: [
      {
        uri: APP_URI,
        mimeType: RESOURCE_MIME_TYPE,
        text: readAppHtml(),
        _meta: {
          ui: {
            prefersBorder: false,
          },
        },
      },
    ],
  }),
);

// 1. Entrypoint & model-visible launcher tool
server.registerTool(
  'open_prompt_lens',
  {
    title: '语镜 · Prompt Lens',
    description:
      'Open the 语镜 (Prompt Lens) visual prompt expansion and interactive term-chip workbench in the side pane. Pass initialPrompt if the user already provided a prompt to expand and refine.',
    inputSchema: {
      initialPrompt: z.string().optional().describe('Optional prompt text to pre-expand on open'),
      domain: domainSchema.describe('Optional domain hint: auto, image, code, or writing'),
    },
    _meta: {
      ui: {
        resourceUri: APP_URI,
      },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: '语镜 · Prompt Lens', hideFloatingComposer: true },
          { type: 'global', title: '语镜 · Prompt Lens' },
        ],
      },
    },
  },
  async (args) => {
    const { config, envSource } = loadSettings();
    const settingsSummary = toMaskedSettings(config, envSource);
    const initialPrompt = args.initialPrompt?.trim();
    const requestedDomain: DomainMode = args.domain ?? 'auto';

    let initialExpansion: ExpandResult | undefined;
    if (initialPrompt) {
      initialExpansion = await runExpand(initialPrompt, requestedDomain);
    }

    const payload: OpenPromptLensPayload = {
      settingsSummary,
      presets: PRESET_EXAMPLES,
      ...(initialExpansion ? { initialExpansion } : {}),
    };

    const textSummary = initialExpansion
      ? `已在语镜（Prompt Lens）中打开并扩写提示词（领域：${initialExpansion.detectedDomain}，引擎：${initialExpansion.engineMode}，标注了 ${initialExpansion.segments.filter((s) => s.type === 'term').length} 个可交互专业术语）。`
      : `已打开语镜（Prompt Lens）工作台（当前引擎：${settingsSummary.effectiveMode}）。请在面板中输入简短提示词，点击色块即可切换专业术语。`;

    return {
      content: [{ type: 'text', text: textSummary }],
      structuredContent: payload as unknown as Record<string, unknown>,
    };
  },
);

// 2. Stage 1 expansion (app-only)
server.registerTool(
  'expand_prompt',
  {
    title: 'Expand Prompt',
    description: 'Expand a prompt and tag high-leverage professional terms as interactive chips.',
    inputSchema: {
      prompt: z.string().min(1),
      domain: domainSchema,
    },
    _meta: {
      ui: { visibility: ['app'] },
    },
  },
  async (args) => {
    const result = await runExpand(args.prompt, args.domain ?? 'auto');
    return {
      content: [{ type: 'text', text: assemblePlainText(result.segments) }],
      structuredContent: result as unknown as Record<string, unknown>,
    };
  },
);

// 3. Stage 2 peer term options (app-only, cached)
server.registerTool(
  'fetch_term_options',
  {
    title: 'Fetch Term Options',
    description: 'Fetch parallel replacement options for a highlighted term chip.',
    inputSchema: {
      term: z.string().min(1),
      domain: detectedDomainSchema,
      category: termCategorySchema.optional(),
      categoryLabel: z.string().optional(),
      promptContext: z.string().optional(),
      forceRefresh: z.boolean().optional(),
    },
    _meta: {
      ui: { visibility: ['app'] },
    },
  },
  async (args) => {
    const domain: DetectedDomain = args.domain;
    const term = args.term.trim();

    if (!args.forceRefresh) {
      const cached = getCachedTermOptions(domain, term);
      if (cached && cached.length > 0) {
        const res = {
          term,
          domain,
          options: cached,
          cached: true,
          engineMode: 'demo' as const,
        };
        return {
          content: [{ type: 'text', text: `Loaded ${cached.length} cached options for ${term}` }],
          structuredContent: res as unknown as Record<string, unknown>,
        };
      }
    }

    const { config } = loadSettings();
    const effectiveMode = getEffectiveMode(config);

    if (effectiveMode === 'live' && config.apiKey?.trim()) {
      try {
        const options = await fetchTermOptionsWithLLM(config, {
          term,
          categoryLabel: args.categoryLabel ?? '术语',
          domain,
          promptContext: args.promptContext ?? term,
        });
        setCachedTermOptions(domain, term, options);
        const res = {
          term,
          domain,
          options,
          cached: false,
          engineMode: 'live' as const,
        };
        return {
          content: [{ type: 'text', text: `Generated ${options.length} live options for ${term}` }],
          structuredContent: res as unknown as Record<string, unknown>,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const fallback = fetchTermOptionsDemo(term, domain, args.category as TermCategory | undefined);
        return {
          content: [{ type: 'text', text: `Fallback options for ${term}` }],
          structuredContent: {
            term,
            domain,
            options: fallback,
            cached: false,
            engineMode: 'demo',
            warning: `Live 备选词拉取失败（${msg}），已使用内置词库。`,
          },
        };
      }
    }

    const options = fetchTermOptionsDemo(term, domain, args.category as TermCategory | undefined);
    setCachedTermOptions(domain, term, options);
    return {
      content: [{ type: 'text', text: `Loaded ${options.length} demo options for ${term}` }],
      structuredContent: {
        term,
        domain,
        options,
        cached: false,
        engineMode: 'demo',
      },
    };
  },
);

// 4. Coherence polish preserving all term chips verbatim (app-only)
server.registerTool(
  'polish_prompt',
  {
    title: 'Polish Prompt Coherence',
    description: 'Smooth surrounding text segments around modified term chips without altering any chip.',
    inputSchema: {
      segments: z.array(segmentSchema),
    },
    _meta: {
      ui: { visibility: ['app'] },
    },
  },
  async (args) => {
    const segments = args.segments as PromptSegment[];
    const { config } = loadSettings();
    const effectiveMode = getEffectiveMode(config);

    if (effectiveMode === 'live' && config.apiKey?.trim()) {
      try {
        const res = await polishPromptWithLLM(config, segments);
        return {
          content: [{ type: 'text', text: res.summary ?? 'Polished prompt' }],
          structuredContent: res as unknown as Record<string, unknown>,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const demo = polishPromptDemo(segments);
        return {
          content: [{ type: 'text', text: demo.summary ?? 'Polished prompt (demo fallback)' }],
          structuredContent: {
            ...demo,
            warning: `Live 润色失败（${msg}），已使用本地轻度衔接整理。`,
          },
        };
      }
    }

    const res = polishPromptDemo(segments);
    return {
      content: [{ type: 'text', text: res.summary ?? 'Polished prompt' }],
      structuredContent: res as unknown as Record<string, unknown>,
    };
  },
);

// 5. Get masked settings (app-only)
server.registerTool(
  'get_settings',
  {
    title: 'Get Settings',
    description: 'Read masked Prompt Lens LLM provider settings.',
    inputSchema: {},
    _meta: {
      ui: { visibility: ['app'] },
    },
  },
  async () => {
    const { config, envSource } = loadSettings();
    const masked = toMaskedSettings(config, envSource);
    return {
      content: [{ type: 'text', text: `Mode: ${masked.effectiveMode}, provider: ${masked.provider}` }],
      structuredContent: masked as unknown as Record<string, unknown>,
    };
  },
);

// 6. Save settings (app-only)
server.registerTool(
  'save_settings',
  {
    title: 'Save Settings',
    description: 'Persist Prompt Lens LLM provider settings to plugin data storage.',
    inputSchema: {
      mode: z.enum(['auto', 'demo', 'live']).optional(),
      polishMode: z.enum(['auto', 'manual', 'off']).optional(),
      provider: z.enum(['openai-compatible', 'gemini']).optional(),
      baseUrl: z.string().min(1).optional(),
      model: z.string().min(1).optional(),
      apiKey: z.string().optional(),
      clearApiKey: z.boolean().optional(),
    },
    _meta: {
      ui: { visibility: ['app'] },
    },
  },
  async (args) => {
    const masked = saveSettings(args);
    return {
      content: [{ type: 'text', text: `Settings saved. Effective mode: ${masked.effectiveMode}` }],
      structuredContent: masked as unknown as Record<string, unknown>,
    };
  },
);

// 7. Test LLM connection (app-only)
server.registerTool(
  'test_connection',
  {
    title: 'Test LLM Connection',
    description: 'Test the configured or candidate LLM API connection.',
    inputSchema: {
      provider: z.enum(['openai-compatible', 'gemini']).optional(),
      baseUrl: z.string().optional(),
      model: z.string().optional(),
      apiKey: z.string().optional(),
    },
    _meta: {
      ui: { visibility: ['app'] },
    },
  },
  async (args) => {
    const { config: stored } = loadSettings();
    const candidate = {
      mode: 'live' as const,
      polishMode: stored.polishMode,
      provider: args.provider ?? stored.provider,
      baseUrl: args.baseUrl?.trim() || stored.baseUrl,
      model: args.model?.trim() || stored.model,
      apiKey: args.apiKey?.trim() || stored.apiKey,
    };
    const res = await testConnectionWithLLM(candidate);
    return {
      content: [{ type: 'text', text: res.message }],
      structuredContent: res as unknown as Record<string, unknown>,
    };
  },
);

// Avoid unused import warning if needed
void detectDomainHeuristically;

async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('[prompt-lens] Fatal server error:', err);
  process.exit(1);
});
