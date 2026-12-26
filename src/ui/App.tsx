import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  AlertTriangle,
  Check,
  Copy,
  Paperclip,
  Send,
  Settings2,
  Sparkles,
  Loader2,
  Wand2,
} from 'lucide-react';
import type {
  DetectedDomain,
  DomainMode,
  ExpandResult,
  MaskedProviderConfig,
  PolishMode,
  PolishResult,
  PresetExample,
  PromptSegment,
  TermOption,
  TermOptionsResult,
  TermSegment,
  TestConnectionResult,
} from '../shared/types.js';
import { useMcpApp } from './useMcpApp.js';
import { PromptCanvas } from './PromptCanvas.js';
import { TermPopover } from './TermPopover.js';
import { SettingsDrawer } from './SettingsDrawer.js';

const DOMAIN_TABS: Array<{ id: DomainMode; label: string }> = [
  { id: 'auto', label: '自动' },
  { id: 'image', label: '生图' },
  { id: 'code', label: '编程' },
  { id: 'writing', label: '写作' },
];

const FALLBACK_PRESETS: PresetExample[] = [
  {
    id: 'wuxia-bamboo',
    label: '竹林白袍大侠舞剑',
    domain: 'image',
    prompt: '生成图片：白袍大侠，头戴斗笠，在竹林中舞剑，有竹叶落下',
  },
  {
    id: 'login-api',
    label: '用户登录注册接口',
    domain: 'code',
    prompt: '帮我做一个用户登录注册接口',
  },
  {
    id: 'saas-dashboard',
    label: 'SaaS 仪表盘首页',
    domain: 'code',
    prompt: '设计一个现代 SaaS 数据仪表盘首页',
  },
];

const POLISH_TABS: Array<{ id: PolishMode; label: string; title: string }> = [
  { id: 'auto', label: '始终开启', title: '每次更换术语后自动润色上下文衔接' },
  { id: 'manual', label: '手动', title: '需要时点击右侧「立即润色」' },
  { id: 'off', label: '关闭', title: '仅做精确局部替换，不自动或手动改写上下文' },
];

const DEFAULT_SETTINGS: MaskedProviderConfig = {
  mode: 'auto',
  polishMode: 'manual',
  provider: 'openai-compatible',
  baseUrl: 'https://api.openai.com/v1',
  model: 'gpt-4o-mini',
  hasApiKey: false,
  maskedApiKey: '',
  effectiveMode: 'demo',
};

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback for sandboxed iframes
  }
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.style.position = 'fixed';
    el.style.left = '-9999px';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

export function App() {
  const {
    connected,
    standalone,
    capabilities,
    initialPayload,
    pendingInputPrompt,
    callTool,
    sendToConversation,
    attachToComposer,
  } = useMcpApp();

  const [domain, setDomain] = useState<DomainMode>('auto');
  const [polishMode, setPolishMode] = useState<PolishMode>('manual');
  const [inputText, setInputText] = useState('');
  const [presets, setPresets] = useState<PresetExample[]>(FALLBACK_PRESETS);
  const [settings, setSettings] = useState<MaskedProviderConfig>(DEFAULT_SETTINGS);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [expanding, setExpanding] = useState(false);
  const [polishing, setPolishing] = useState(false);
  const [segments, setSegments] = useState<PromptSegment[]>([]);
  const [detectedDomain, setDetectedDomain] = useState<DetectedDomain>('image');
  const [banner, setBanner] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const [activePopover, setActivePopover] = useState<{
    termId: string;
    rect: DOMRect;
  } | null>(null);
  const [loadingTermIds, setLoadingTermIds] = useState<Record<string, boolean>>({});

  const [copied, setCopied] = useState(false);
  const [sent, setSent] = useState(false);
  const [attached, setAttached] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const hydratedRef = useRef(false);
  const activeReqRef = useRef(0);
  const polishReqRef = useRef(0);

  // Sync host-delivered initial tool result
  useEffect(() => {
    if (!initialPayload || hydratedRef.current) return;
    hydratedRef.current = true;
    if (initialPayload.presets?.length) {
      setPresets(initialPayload.presets);
    }
    if (initialPayload.settingsSummary) {
      setSettings(initialPayload.settingsSummary);
      setPolishMode(initialPayload.settingsSummary.polishMode ?? 'manual');
    }
    if (initialPayload.initialExpansion) {
      const exp = initialPayload.initialExpansion;
      setInputText(exp.sourcePrompt);
      setDetectedDomain(exp.detectedDomain);
      setSegments(exp.segments);
      setBanner(exp.warning ?? null);
    }
  }, [initialPayload]);

  // If tool input arrived before result, populate input box immediately
  useEffect(() => {
    if (pendingInputPrompt && !hydratedRef.current) {
      setInputText(pendingInputPrompt);
    }
  }, [pendingInputPrompt]);

  // Refresh settings on connect in case payload was empty
  useEffect(() => {
    if (!connected || !capabilities.serverTools) return;
    callTool<MaskedProviderConfig>('get_settings')
      .then((res) => {
        if (res && typeof res === 'object') {
          setSettings(res);
          setPolishMode(res.polishMode ?? 'manual');
        }
      })
      .catch(() => {});
  }, [connected, capabilities.serverTools, callTool]);

  // Auto-resize composer textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 46), 150)}px`;
  }, [inputText]);

  const assemblePrompt = useMemo(() => segments.map((s) => s.value).join(''), [segments]);
  const modifiedCount = useMemo(
    () => segments.filter((s) => s.type === 'term' && s.value !== s.originalValue).length,
    [segments],
  );
  const activeTerm = useMemo(() => {
    if (!activePopover) return null;
    const found = segments.find((s) => s.id === activePopover.termId && s.type === 'term');
    return (found as TermSegment | undefined) ?? null;
  }, [activePopover, segments]);

  const flashNotice = useCallback((msg: string) => {
    setStatusNotice(msg);
    window.setTimeout(() => {
      setStatusNotice((prev) => (prev === msg ? null : prev));
    }, 2800);
  }, []);

  // Background Stage 2 prefetch (max 3 concurrent)
  const prefetchOptions = useCallback(
    async (reqId: number, targetDomain: DetectedDomain, list: PromptSegment[]) => {
      if (!capabilities.serverTools) return;
      const pending = list.filter(
        (s): s is TermSegment => s.type === 'term' && s.optionsStatus === 'pending',
      );
      if (pending.length === 0) return;

      const context = list.map((s) => s.value).join('');
      const queue = [...pending];

      const worker = async () => {
        while (queue.length > 0 && activeReqRef.current === reqId) {
          const term = queue.shift()!;
          setLoadingTermIds((prev) => ({ ...prev, [term.id]: true }));
          try {
            const res = await callTool<TermOptionsResult>('fetch_term_options', {
              term: term.value,
              domain: targetDomain,
              category: term.category,
              categoryLabel: term.categoryLabel,
              promptContext: context,
            });
            if (activeReqRef.current !== reqId) return;
            setSegments((prev) =>
              prev.map((seg) =>
                seg.id === term.id && seg.type === 'term'
                  ? { ...seg, options: res.options, optionsStatus: 'ready' }
                  : seg,
              ),
            );
          } catch {
            // Leave ready for manual retry on click
          } finally {
            setLoadingTermIds((prev) => {
              const next = { ...prev };
              delete next[term.id];
              return next;
            });
          }
        }
      };

      await Promise.all(Array.from({ length: Math.min(3, queue.length) }, () => worker()));
    },
    [callTool, capabilities.serverTools],
  );

  const handleExpand = useCallback(
    async (promptOverride?: string, domainOverride?: DomainMode) => {
      const targetPrompt = (promptOverride ?? inputText).trim();
      const targetDomain = domainOverride ?? domain;
      if (!targetPrompt) return;

      if (!connected || !capabilities.serverTools) {
        setBanner('当前不在 Antigravity MCP 宿主内，请在侧边栏打开 Prompt Lens 插件体验完整后端能力。');
        return;
      }

      const reqId = ++activeReqRef.current;
      setActivePopover(null);
      setExpanding(true);
      setBanner(null);

      try {
        const res = await callTool<ExpandResult>('expand_prompt', {
          prompt: targetPrompt,
          domain: targetDomain,
        });
        if (activeReqRef.current !== reqId) return;
        setSegments(res.segments);
        setDetectedDomain(res.detectedDomain);
        setBanner(res.warning ?? null);
        void prefetchOptions(reqId, res.detectedDomain, res.segments);
      } catch (err) {
        if (activeReqRef.current !== reqId) return;
        setBanner(err instanceof Error ? err.message : '扩写失败，请重试。');
      } finally {
        if (activeReqRef.current === reqId) setExpanding(false);
      }
    },
    [callTool, capabilities.serverTools, connected, domain, inputText, prefetchOptions],
  );

  const fetchSingleTermOptions = useCallback(
    async (term: TermSegment, forceRefresh = false) => {
      if (!capabilities.serverTools) return;
      setLoadingTermIds((prev) => ({ ...prev, [term.id]: true }));
      try {
        const res = await callTool<TermOptionsResult>('fetch_term_options', {
          term: term.originalValue,
          domain: detectedDomain,
          category: term.category,
          categoryLabel: term.categoryLabel,
          promptContext: assemblePrompt,
          forceRefresh,
        });
        setSegments((prev) =>
          prev.map((seg) =>
            seg.id === term.id && seg.type === 'term'
              ? { ...seg, options: res.options, optionsStatus: 'ready' }
              : seg,
          ),
        );
        if (res.warning) flashNotice(res.warning);
      } catch (err) {
        flashNotice(err instanceof Error ? err.message : '获取备选词失败');
      } finally {
        setLoadingTermIds((prev) => {
          const next = { ...prev };
          delete next[term.id];
          return next;
        });
      }
    },
    [assemblePrompt, callTool, capabilities.serverTools, detectedDomain, flashNotice],
  );

  const handleOpenTerm = useCallback(
    (term: TermSegment, rect: DOMRect) => {
      setActivePopover({ termId: term.id, rect });
      if (term.optionsStatus === 'pending' && term.options.length < 2) {
        void fetchSingleTermOptions(term, false);
      }
    },
    [fetchSingleTermOptions],
  );

  const runPolish = useCallback(
    async (targetSegments: PromptSegment[], silentIfUnchanged = false) => {
      if (!capabilities.serverTools || targetSegments.length === 0) return;
      const reqId = ++polishReqRef.current;
      setPolishing(true);
      try {
        const res = await callTool<PolishResult>('polish_prompt', { segments: targetSegments });
        if (polishReqRef.current !== reqId) return;
        // Merge ONLY updated text segments by id so concurrent term edits are never overwritten.
        const textUpdates = new Map<string, string>();
        for (const s of res.segments) {
          if (s.type === 'text') textUpdates.set(s.id, s.value);
        }
        setSegments((prev) =>
          prev.map((seg) => {
            if (seg.type !== 'text') return seg;
            const nextVal = textUpdates.get(seg.id);
            return nextVal !== undefined && nextVal !== seg.value ? { ...seg, value: nextVal } : seg;
          }),
        );
        if (res.warning) setBanner(res.warning);
        if (res.summary && (!silentIfUnchanged || res.changed)) {
          flashNotice(res.summary);
        }
      } catch (err) {
        if (polishReqRef.current !== reqId) return;
        flashNotice(err instanceof Error ? err.message : '润色失败');
      } finally {
        if (polishReqRef.current === reqId) setPolishing(false);
      }
    },
    [callTool, capabilities.serverTools, flashNotice],
  );

  const handleSelectOption = useCallback(
    (termId: string, option: TermOption) => {
      const nextSegments = segments.map((seg) =>
        seg.id === termId && seg.type === 'term'
          ? {
              ...seg,
              value: option.label,
              brief: option.brief || seg.brief,
            }
          : seg,
      );
      setSegments(nextSegments);
      setActivePopover(null);
      if (polishMode === 'auto') {
        void runPolish(nextSegments, true);
      }
    },
    [polishMode, runPolish, segments],
  );

  const handleCustomTerm = useCallback(
    (termId: string, value: string) => {
      const nextSegments = segments.map((seg) =>
        seg.id === termId && seg.type === 'term'
          ? {
              ...seg,
              value,
              brief: '用户自定义替换词',
              options: seg.options.some((o) => o.label === value)
                ? seg.options
                : [{ label: value, brief: '自定义输入' }, ...seg.options],
            }
          : seg,
      );
      setSegments(nextSegments);
      setActivePopover(null);
      if (polishMode === 'auto') {
        void runPolish(nextSegments, true);
      }
    },
    [polishMode, runPolish, segments],
  );

  const handleResetTerm = useCallback(
    (termId: string) => {
      const nextSegments = segments.map((seg) =>
        seg.id === termId && seg.type === 'term'
          ? { ...seg, value: seg.originalValue }
          : seg,
      );
      setSegments(nextSegments);
      setActivePopover(null);
      if (polishMode === 'auto') {
        void runPolish(nextSegments, true);
      }
    },
    [polishMode, runPolish, segments],
  );

  const handleResetAll = useCallback(() => {
    setSegments((prev) =>
      prev.map((seg) =>
        seg.type === 'term' ? { ...seg, value: seg.originalValue } : seg,
      ),
    );
    flashNotice('已还原全部原始术语');
  }, [flashNotice]);

  const handlePolish = useCallback(() => {
    if (polishMode === 'off') return;
    void runPolish(segments, false);
  }, [polishMode, runPolish, segments]);

  const handleChangePolishMode = useCallback(
    (nextMode: PolishMode) => {
      setPolishMode(nextMode);
      setSettings((prev) => ({ ...prev, polishMode: nextMode }));
      if (connected && capabilities.serverTools) {
        callTool<MaskedProviderConfig>('save_settings', { polishMode: nextMode })
          .then((updated) => {
            if (updated && typeof updated === 'object') setSettings(updated);
          })
          .catch(() => {});
      }
      if (nextMode === 'auto' && segments.length > 0 && modifiedCount > 0) {
        void runPolish(segments, false);
      } else if (nextMode === 'auto') {
        flashNotice('一致性润色：始终开启（改词后自动微调衔接语）');
      } else if (nextMode === 'manual') {
        flashNotice('一致性润色：手动模式（需要时点击「立即润色」）');
      } else {
        flashNotice('一致性润色：已关闭（仅做精确局部替换）');
      }
    },
    [callTool, capabilities.serverTools, connected, flashNotice, modifiedCount, runPolish, segments],
  );

  const handleCopy = useCallback(async () => {
    const text = assemblePrompt || inputText.trim();
    if (!text) return;
    const ok = await copyText(text);
    if (ok) {
      setCopied(true);
      flashNotice('已复制到剪贴板');
      window.setTimeout(() => setCopied(false), 1800);
    } else {
      flashNotice('复制失败，请手动选中复制');
    }
  }, [assemblePrompt, flashNotice, inputText]);

  const handleSend = useCallback(async () => {
    const text = assemblePrompt || inputText.trim();
    if (!text) return;
    const res = await sendToConversation(text);
    if (res.ok) {
      setSent(true);
      flashNotice('已发送到当前对话');
      window.setTimeout(() => setSent(false), 1800);
    } else {
      flashNotice(res.error ?? '发送失败');
    }
  }, [assemblePrompt, flashNotice, inputText, sendToConversation]);

  const handleAttach = useCallback(async () => {
    const text = assemblePrompt || inputText.trim();
    if (!text) return;
    const res = await attachToComposer(text);
    if (res.ok) {
      setAttached(true);
      flashNotice('已挂载到输入框下一条消息');
      window.setTimeout(() => setAttached(false), 1800);
    } else {
      flashNotice(res.error ?? '挂载失败');
    }
  }, [assemblePrompt, attachToComposer, flashNotice, inputText]);

  const handleSaveSettings = useCallback(
    async (input: {
      mode: 'auto' | 'demo' | 'live';
      polishMode: PolishMode;
      provider: 'openai-compatible' | 'gemini';
      baseUrl: string;
      model: string;
      apiKey?: string;
      clearApiKey?: boolean;
    }) => {
      const updated = await callTool<MaskedProviderConfig>('save_settings', input);
      setSettings(updated);
      setPolishMode(updated.polishMode ?? 'manual');
      setBanner(null);
      flashNotice(`设置已保存 · 当前模式：${updated.effectiveMode === 'live' ? 'Live LLM' : 'Demo'}`);
      return updated;
    },
    [callTool, flashNotice],
  );

  const handleTestConnection = useCallback(
    async (input: {
      provider: 'openai-compatible' | 'gemini';
      baseUrl: string;
      model: string;
      apiKey?: string;
    }) => callTool<TestConnectionResult>('test_connection', input),
    [callTool],
  );

  const hasPrompt = segments.length > 0 || expanding;

  return (
    <MotionConfig reducedMotion="user">
      <div className="pl-shell">
        {/* Header */}
        <header className="pl-header">
          <div className="pl-brand">
            <span className="pl-brand-mark" aria-hidden="true">
              <Sparkles size={14} />
            </span>
            <span className="pl-brand-title">
              语镜
              <span style={{ fontWeight: 450, fontSize: 11.5, color: 'var(--pl-text-muted)', marginLeft: 5 }}>
                Prompt Lens
              </span>
            </span>
          </div>

          <div className="pl-header-actions">
            <button
              type="button"
              className={`pl-mode-badge${settings.effectiveMode === 'live' ? ' is-live' : ''}`}
              onClick={() => setSettingsOpen(true)}
              title="点击切换 Demo / Live LLM 引擎"
            >
              <span className="pl-mode-dot" />
              {settings.effectiveMode === 'live' ? 'Live' : 'Demo'}
            </button>
            <button
              type="button"
              className="pl-icon-btn"
              onClick={() => setSettingsOpen(true)}
              aria-label="引擎设置"
              title="引擎与 API 设置"
            >
              <Settings2 size={15} />
            </button>
          </div>
        </header>

        {/* Main Scroll Area */}
        <main className="pl-scroll">
          {/* Domain Switcher */}
          <div className="pl-domain-row">
            <div className="pl-segmented" role="tablist" aria-label="提示词领域">
              {DOMAIN_TABS.map((tab) => {
                const active = domain === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={`pl-seg-btn${active ? ' is-active' : ''}`}
                    onClick={() => setDomain(tab.id)}
                  >
                    {active && (
                      <motion.span
                        layoutId="pl-domain-pill"
                        className="pl-seg-indicator"
                        transition={{ type: 'spring', stiffness: 520, damping: 36 }}
                      />
                    )}
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {standalone && (
              <span className="pl-hint" style={{ color: 'var(--pl-warn-text)' }}>
                独立预览模式
              </span>
            )}
          </div>

          {/* Input Composer */}
          <div className="pl-composer">
            <textarea
              ref={textareaRef}
              className="pl-textarea"
              placeholder="输入一句简短想法，例如：白袍大侠在竹林舞剑 / 帮我做用户登录接口…"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault();
                  void handleExpand();
                }
              }}
            />
            <div className="pl-composer-foot">
              <span className="pl-hint">Ctrl + Enter 扩写标注</span>
              <button
                type="button"
                className="pl-btn-primary"
                disabled={expanding || !inputText.trim()}
                onClick={() => void handleExpand()}
              >
                {expanding ? (
                  <Loader2 size={13} className="pl-spin" />
                ) : (
                  <Sparkles size={13} />
                )}
                {segments.length > 0 ? '重新扩写' : '扩写并标注'}
              </button>
            </div>
          </div>

          {/* Quick-try presets */}
          <div className="pl-presets">
            <span className="pl-presets-label">试一下：</span>
            {presets.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className="pl-preset-pill"
                onClick={() => {
                  setInputText(preset.prompt);
                  setDomain(preset.domain);
                  void handleExpand(preset.prompt, preset.domain);
                }}
              >
                {preset.label}
              </button>
            ))}
          </div>

          {/* Warning / Fallback Banner */}
          <AnimatePresence>
            {banner && (
              <motion.div
                className="pl-alert"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
              >
                <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
                <span>{banner}</span>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Visualized Expansion Canvas */}
          {hasPrompt ? (
            <PromptCanvas
              segments={segments}
              detectedDomain={detectedDomain}
              loading={expanding}
              polishing={polishing}
              modifiedCount={modifiedCount}
              activeTermId={activePopover?.termId ?? null}
              onOpenTerm={handleOpenTerm}
              onResetAll={handleResetAll}
            />
          ) : (
            <div className="pl-empty">
              <div className="pl-empty-title">把模糊想法变成可控的专业提示词</div>
              <div className="pl-empty-sub">
                输入短句或点击上方示例。系统会扩写内容并将关键专业术语标成色块，点击即可切换同维度选项或自行填写。
              </div>
            </div>
          )}

          {/* Subtle status toast */}
          <AnimatePresence>
            {statusNotice && (
              <motion.div
                className="pl-status-toast"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
              >
                {statusNotice}
              </motion.div>
            )}
          </AnimatePresence>
        </main>

        {/* Always-Visible 3-State Coherence Polish Bar */}
        <div className="pl-polish-bar" aria-label="一致性润色控制">
          <div className="pl-polish-left">
            <span className="pl-polish-label">
              <Wand2 size={12} />
              一致性润色
            </span>
            <div className="pl-segmented pl-polish-seg" role="radiogroup" aria-label="一致性润色模式">
              {POLISH_TABS.map((tab) => {
                const active = polishMode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    title={tab.title}
                    className={`pl-seg-btn pl-polish-seg-btn${active ? ' is-active' : ''}`}
                    onClick={() => handleChangePolishMode(tab.id)}
                  >
                    {active && (
                      <motion.span
                        layoutId="pl-polish-pill"
                        className="pl-seg-indicator"
                        transition={{ type: 'spring', stiffness: 520, damping: 36 }}
                      />
                    )}
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pl-polish-right">
            {polishMode === 'auto' && (
              <span className="pl-polish-state is-auto">
                {polishing && <Loader2 size={11} className="pl-spin" />}
                {polishing ? '润色中…' : '改词自动润色'}
              </span>
            )}
            {polishMode === 'manual' && (
              <button
                type="button"
                className={`pl-btn-subtle pl-polish-action${modifiedCount > 0 ? ' is-accent' : ''}`}
                disabled={segments.length === 0 || polishing}
                onClick={handlePolish}
                title="只微调连接词，绝不改动你已选定的术语色块"
              >
                {polishing ? <Loader2 size={11} className="pl-spin" /> : <Wand2 size={11} />}
                {polishing ? '润色中…' : modifiedCount > 0 ? `立即润色 (${modifiedCount})` : '立即润色'}
              </button>
            )}
            {polishMode === 'off' && (
              <span className="pl-polish-state is-off">仅局部替换</span>
            )}
          </div>
        </div>

        {/* Sticky Bottom Action Bar */}
        <footer className="pl-footer">
          <div className="pl-footer-group">
            <button
              type="button"
              className="pl-btn-ghost"
              disabled={!assemblePrompt && !inputText.trim()}
              onClick={() => void handleCopy()}
            >
              {copied ? <Check size={13} /> : <Copy size={13} />}
              {copied ? '已复制' : '复制'}
            </button>
          </div>

          <div className="pl-footer-group">
            {capabilities.updateModelContext && (
              <button
                type="button"
                className="pl-btn-ghost"
                disabled={!assemblePrompt && !inputText.trim()}
                onClick={() => void handleAttach()}
                title="挂载为下一条消息的上下文胶囊"
              >
                {attached ? <Check size={13} /> : <Paperclip size={13} />}
                {attached ? '已挂载' : '挂载'}
              </button>
            )}
            {capabilities.message && (
              <button
                type="button"
                className="pl-btn-primary"
                disabled={!assemblePrompt && !inputText.trim()}
                onClick={() => void handleSend()}
              >
                {sent ? <Check size={13} /> : <Send size={13} />}
                {sent ? '已发送' : '发送到对话'}
              </button>
            )}
          </div>
        </footer>

        {/* Term Replacement Popover */}
        <AnimatePresence>
          {activeTerm && activePopover && (
            <TermPopover
              key={activeTerm.id}
              term={activeTerm}
              anchorRect={activePopover.rect}
              loading={Boolean(loadingTermIds[activeTerm.id])}
              onSelect={(opt) => handleSelectOption(activeTerm.id, opt)}
              onCustomSubmit={(val) => handleCustomTerm(activeTerm.id, val)}
              onResetOriginal={() => handleResetTerm(activeTerm.id)}
              onRefresh={() => void fetchSingleTermOptions(activeTerm, true)}
              onClose={() => setActivePopover(null)}
            />
          )}
        </AnimatePresence>

        {/* Settings Slide-Over Drawer */}
        <AnimatePresence>
          {settingsOpen && (
            <SettingsDrawer
              settings={settings}
              onSave={handleSaveSettings}
              onTest={handleTestConnection}
              onClose={() => setSettingsOpen(false)}
            />
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
export default App;
