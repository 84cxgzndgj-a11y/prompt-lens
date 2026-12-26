import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  Copy,
  GripVertical,
  Loader2,
  Minimize2,
  Pin,
  Settings2,
  Sparkles,
  Wand2,
} from 'lucide-react';
import type {
  DetectedDomain,
  DomainMode,
  MaskedProviderConfig,
  PolishMode,
  PresetExample,
  PromptSegment,
  TermOption,
  TermSegment,
} from '../../shared/types.js';
import type { CompanionPrefs, PromptLensDesktopAPI } from '../preload.js';
import { PromptCanvas } from '../../ui/PromptCanvas.js';
import { TermPopover } from '../../ui/TermPopover.js';
import { SettingsDrawer } from '../../ui/SettingsDrawer.js';

declare global {
  interface Window {
    promptLensDesktop: PromptLensDesktopAPI;
  }
}

const DOMAIN_TABS: Array<{ id: DomainMode; label: string }> = [
  { id: 'auto', label: '自动' },
  { id: 'image', label: '生图' },
  { id: 'code', label: '编程' },
  { id: 'writing', label: '写作' },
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

const LIQUID_EASE = [0.16, 1, 0.3, 1] as const;

const PILL_WIDTH = 166;
const PILL_HEIGHT = 42;
const CARD_WIDTH_EMPTY = 552;
const CARD_HEIGHT_EMPTY = 316;
const CARD_WIDTH_FULL = 558;
const CARD_HEIGHT_FULL = 508;

export function CompanionApp() {
  const api = window.promptLensDesktop;

  const [visible, setVisible] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [morphSeq, setMorphSeq] = useState(0);
  const [targetApp, setTargetApp] = useState('Antigravity');
  const [prefs, setPrefs] = useState<CompanionPrefs>({ dockMode: 'smart', offsetX: 0, offsetY: 0 });
  const [capturedMode, setCapturedMode] = useState(false);
  const [showArrivalHint, setShowArrivalHint] = useState(true);

  const [domain, setDomain] = useState<DomainMode>('auto');
  const [polishMode, setPolishMode] = useState<PolishMode>('manual');
  const [inputText, setInputText] = useState('');
  const [presets, setPresets] = useState<PresetExample[]>([]);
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
  const [pasted, setPasted] = useState(false);

  const vesselRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const activeReqRef = useRef(0);
  const polishReqRef = useRef(0);
  const dragRef = useRef<{ active: boolean; moved: boolean; lastX: number; lastY: number }>({
    active: false,
    moved: false,
    lastX: 0,
    lastY: 0,
  });
  const ignoreMouseRef = useRef<boolean>(true);
  const overlayLockRef = useRef<boolean>(false);
  const expandedRef = useRef<boolean>(false);

  overlayLockRef.current = Boolean(activePopover || settingsOpen);
  expandedRef.current = expanded;

  const hasPrompt = segments.length > 0 || expanding;
  const isFullHeight = hasPrompt || settingsOpen;

  // Trigger brushed-glass sweep & rim comet on every morph or major height expansion
  const prevMorphShapeRef = useRef(`${expanded}-${isFullHeight}`);
  useEffect(() => {
    const nextShape = `${expanded}-${isFullHeight}`;
    if (prevMorphShapeRef.current !== nextShape) {
      prevMorphShapeRef.current = nextShape;
      setMorphSeq((s) => s + 1);
    }
  }, [expanded, isFullHeight]);

  // Auto-dismiss brief launch arrival hint after 4.5s
  useEffect(() => {
    if (!showArrivalHint) return;
    const t = window.setTimeout(() => setShowArrivalHint(false), 4500);
    return () => window.clearTimeout(t);
  }, [showArrivalHint]);

  // Sync OS dark/light theme seamlessly
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      document.documentElement.dataset.theme = mq.matches ? 'dark' : 'light';
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, []);

  // Zero-rerender cursor spotlight tracking directly on the Liquid Glass DOM node
  const handleVesselPointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const el = vesselRef.current;
    if (!el) return;
    const cx = e.clientX;
    const cy = e.clientY;
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      const rect = el.getBoundingClientRect();
      el.style.setProperty('--mx', `${cx - rect.left}px`);
      el.style.setProperty('--my', `${cy - rect.top}px`);
    });
  }, []);

  // Click-through mouse forwarding controller
  const updateIgnoreMouse = useCallback(
    (ignore: boolean) => {
      if (ignoreMouseRef.current === ignore) return;
      ignoreMouseRef.current = ignore;
      api.setIgnoreMouse(ignore);
    },
    [api],
  );

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      if (dragRef.current.active) {
        const dx = e.screenX - dragRef.current.lastX;
        const dy = e.screenY - dragRef.current.lastY;
        if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
          dragRef.current.moved = true;
          dragRef.current.lastX = e.screenX;
          dragRef.current.lastY = e.screenY;
          api.nudgeOffset(dx, dy);
        }
        updateIgnoreMouse(false);
        return;
      }
      if (!visible) {
        updateIgnoreMouse(true);
        return;
      }
      if (overlayLockRef.current) {
        updateIgnoreMouse(false);
        return;
      }
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const interactive = Boolean(el?.closest('[data-pl-interactive]'));
      updateIgnoreMouse(!interactive);
    };

    const handlePointerUp = () => {
      if (dragRef.current.active) {
        dragRef.current.active = false;
        api.saveOffset();
      }
    };

    window.addEventListener('pointermove', handlePointerMove, true);
    window.addEventListener('pointerup', handlePointerUp, true);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove, true);
      window.removeEventListener('pointerup', handlePointerUp, true);
    };
  }, [api, updateIgnoreMouse, visible]);

  const flashNotice = useCallback((msg: string) => {
    setStatusNotice(msg);
    window.setTimeout(() => {
      setStatusNotice((prev) => (prev === msg ? null : prev));
    }, 2600);
  }, []);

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

  const prefetchOptions = useCallback(
    async (reqId: number, targetDomain: DetectedDomain, list: PromptSegment[]) => {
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
            const res = await api.fetchOptions({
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
            // retry on manual click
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
    [api],
  );

  const handleExpand = useCallback(
    async (promptOverride?: string, domainOverride?: DomainMode) => {
      const targetPrompt = (promptOverride ?? inputText).trim();
      const targetDomain = domainOverride ?? domain;
      if (!targetPrompt) return;

      const reqId = ++activeReqRef.current;
      setActivePopover(null);
      setExpanding(true);
      setBanner(null);

      try {
        const res = await api.expand({ prompt: targetPrompt, domain: targetDomain });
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
    [api, domain, inputText, prefetchOptions],
  );

  useEffect(() => {
    api.init().then((data) => {
      setSettings(data.settingsSummary);
      setPolishMode(data.settingsSummary.polishMode ?? 'manual');
      setPresets(data.presets);
      setPrefs(data.prefs);
      if (data.targetApp) setTargetApp(data.targetApp);
    });

    const unsubs = [
      api.onVisibility(({ visible: v }) => setVisible(v)),
      api.onExpanded(({ expanded: e }) => {
        setExpanded(e);
        if (e) setShowArrivalHint(false);
        if (!e) {
          setActivePopover(null);
          setSettingsOpen(false);
          setCapturedMode(false);
        } else {
          window.setTimeout(() => textareaRef.current?.focus(), 200);
        }
      }),
      api.onTargetApp(({ name }) => setTargetApp(name)),
      api.onContextSwitched(({ reason, targetApp: nextApp }) => {
        // Cancel any in-flight expansion/polish so stale results cannot repopulate
        activeReqRef.current += 1;
        polishReqRef.current += 1;
        setTargetApp(nextApp);
        setInputText('');
        setSegments([]);
        setBanner(null);
        setActivePopover(null);
        setCapturedMode(false);
        setExpanding(false);
        setPolishing(false);
        if (expandedRef.current) {
          flashNotice(
            reason === 'window'
              ? `已切换至 ${nextApp}，已自动清空`
              : '已切换到新会话，已自动清空',
          );
        }
      }),
      api.onPrefs((next) => setPrefs(next)),
      api.onCapturedDraft(({ text, targetApp: appName }) => {
        setTargetApp(appName);
        setExpanded(true);
        setShowArrivalHint(false);
        setVisible(true);
        setActivePopover(null);
        setSettingsOpen(false);
        if (text && text.trim()) {
          setCapturedMode(true);
          setInputText(text.trim());
          void handleExpand(text.trim(), domain);
        } else {
          setCapturedMode(false);
          flashNotice('未检测到草稿文本，可直接在这里输入');
          window.setTimeout(() => textareaRef.current?.focus(), 200);
        }
      }),
    ];
    return () => unsubs.forEach((fn) => fn());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api]);

  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !activePopover && !settingsOpen) {
        e.preventDefault();
        api.setExpanded(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activePopover, api, expanded, settingsOpen]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 40), 108)}px`;
  }, [inputText, expanded]);

  const runPolish = useCallback(
    async (targetSegments: PromptSegment[], silentIfUnchanged = false) => {
      if (targetSegments.length === 0) return;
      const reqId = ++polishReqRef.current;
      setPolishing(true);
      try {
        const res = await api.polish({ segments: targetSegments });
        if (polishReqRef.current !== reqId) return;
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
        if (res.summary && (!silentIfUnchanged || res.changed)) flashNotice(res.summary);
      } catch (err) {
        if (polishReqRef.current !== reqId) return;
        flashNotice(err instanceof Error ? err.message : '润色失败');
      } finally {
        if (polishReqRef.current === reqId) setPolishing(false);
      }
    },
    [api, flashNotice],
  );

  const fetchSingleTermOptions = useCallback(
    async (term: TermSegment, forceRefresh = false) => {
      setLoadingTermIds((prev) => ({ ...prev, [term.id]: true }));
      try {
        const res = await api.fetchOptions({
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
    [api, assemblePrompt, detectedDomain, flashNotice],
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

  const handleSelectOption = useCallback(
    (termId: string, option: TermOption) => {
      const nextSegments = segments.map((seg) =>
        seg.id === termId && seg.type === 'term'
          ? { ...seg, value: option.label, brief: option.brief || seg.brief }
          : seg,
      );
      setSegments(nextSegments);
      setActivePopover(null);
      if (polishMode === 'auto') void runPolish(nextSegments, true);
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
      if (polishMode === 'auto') void runPolish(nextSegments, true);
    },
    [polishMode, runPolish, segments],
  );

  const handleResetTerm = useCallback(
    (termId: string) => {
      const nextSegments = segments.map((seg) =>
        seg.id === termId && seg.type === 'term' ? { ...seg, value: seg.originalValue } : seg,
      );
      setSegments(nextSegments);
      setActivePopover(null);
      if (polishMode === 'auto') void runPolish(nextSegments, true);
    },
    [polishMode, runPolish, segments],
  );

  const handleResetAll = useCallback(() => {
    setSegments((prev) =>
      prev.map((seg) => (seg.type === 'term' ? { ...seg, value: seg.originalValue } : seg)),
    );
    flashNotice('已还原全部原始术语');
  }, [flashNotice]);

  const handleChangePolishMode = useCallback(
    (nextMode: PolishMode) => {
      setPolishMode(nextMode);
      setSettings((prev) => ({ ...prev, polishMode: nextMode }));
      void api.saveSettings({ polishMode: nextMode }).then((u) => setSettings(u));
      if (nextMode === 'auto' && segments.length > 0 && modifiedCount > 0) {
        void runPolish(segments, false);
      } else if (nextMode === 'auto') {
        flashNotice('一致性润色：始终开启');
      } else if (nextMode === 'manual') {
        flashNotice('一致性润色：手动模式');
      } else {
        flashNotice('一致性润色：已关闭');
      }
    },
    [api, flashNotice, modifiedCount, runPolish, segments],
  );

  const handleCopy = useCallback(async () => {
    const text = assemblePrompt || inputText.trim();
    if (!text) return;
    await api.copyText(text);
    setCopied(true);
    flashNotice('已复制到剪贴板');
    window.setTimeout(() => setCopied(false), 1600);
  }, [api, assemblePrompt, flashNotice, inputText]);

  const handlePasteBack = useCallback(async () => {
    const text = assemblePrompt || inputText.trim();
    if (!text) return;
    setPasted(true);
    window.setTimeout(async () => {
      const res = await api.pasteBack({ text, replaceAll: capturedMode });
      setPasted(false);
      if (!res.ok && res.error) flashNotice(res.error);
    }, 180);
  }, [api, assemblePrompt, capturedMode, flashNotice, inputText]);

  const beginDrag = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    dragRef.current = {
      active: true,
      moved: false,
      lastX: e.screenX,
      lastY: e.screenY,
    };
    updateIgnoreMouse(false);
  };

  const toggleDockMode = () => {
    const next = prefs.dockMode === 'smart' ? 'always' : 'smart';
    void api.setDockMode(next).then((p) => {
      setPrefs(p);
      flashNotice(next === 'smart' ? '已切换：仅伴随 Antigravity / Codex / ChatGPT' : '已切换：始终悬浮置顶');
    });
  };

  const isWorking = expanding || polishing;
  const targetWidth = expanded ? (isFullHeight ? CARD_WIDTH_FULL : CARD_WIDTH_EMPTY) : PILL_WIDTH;
  const targetHeight = expanded ? (isFullHeight ? CARD_HEIGHT_FULL : CARD_HEIGHT_EMPTY) : PILL_HEIGHT;
  const targetRadius = expanded ? 26 : 21;

  // Asymmetric variable-speed liquid springs (surge fast -> viscous delayed pull -> velvet settle)
  const vesselTransition = expanded
    ? {
        width: { type: 'spring' as const, stiffness: 360, damping: 26, mass: 0.80 },
        height: { type: 'spring' as const, stiffness: 270, damping: 24, mass: 0.94, delay: 0.045 },
        borderRadius: { duration: 0.44, ease: LIQUID_EASE },
      }
    : {
        height: { type: 'spring' as const, stiffness: 430, damping: 32, mass: 0.78 },
        width: { type: 'spring' as const, stiffness: 380, damping: 31, mass: 0.82, delay: 0.025 },
        borderRadius: { duration: 0.34, ease: LIQUID_EASE },
      };

  return (
    <MotionConfig reducedMotion="user">
      <div
        className="di-stage"
        onPointerDown={(e) => {
          if (expanded && !activePopover && !settingsOpen && e.target === e.currentTarget) {
            api.setExpanded(false);
          }
        }}
      >
        <AnimatePresence>
          {visible && !expanded && showArrivalHint && (
            <motion.div
              key="arrival-tip"
              className="di-arrival-tip"
              initial={{ opacity: 0, y: 10, scale: 0.92, filter: 'blur(4px)' }}
              animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
              exit={{ opacity: 0, y: 6, scale: 0.94, filter: 'blur(4px)' }}
              transition={{ duration: 0.42, ease: LIQUID_EASE }}
            >
              <Sparkles size={12} style={{ color: 'var(--pl-accent)' }} />
              语镜已停靠在输入框旁 · 点我或按 Alt+E 体验
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {visible && (
            <motion.div
              key="vessel-shell"
              className="di-vessel-shell"
              initial={{ opacity: 0, y: 16, scale: 0.86, filter: 'blur(6px)' }}
              animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
              exit={{ opacity: 0, y: 14, scale: 0.84, filter: 'blur(6px)' }}
              transition={{ type: 'spring', stiffness: 360, damping: 28, mass: 0.82 }}
              style={{ borderRadius: targetRadius }}
            >
              {/* Soft outer Apple Intelligence aura when working */}
              <AnimatePresence>
                {isWorking && (
                  <motion.div
                    key="halo-blur"
                    className="di-halo-blur"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 0.72 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.35 }}
                  />
                )}
              </AnimatePresence>

              {/* Single unbroken physical Liquid Glass vessel */}
              <motion.div
                ref={vesselRef}
                data-pl-interactive="true"
                className={`di-vessel${expanded ? ' is-expanded' : ''}`}
                onPointerMove={handleVesselPointerMove}
                whileHover={!expanded ? { scale: 1.032, y: -1.5 } : undefined}
                whileTap={!expanded ? { scale: 0.95 } : undefined}
                animate={{
                  width: targetWidth,
                  height: targetHeight,
                  borderRadius: targetRadius,
                }}
                transition={vesselTransition}
              >
                {/* Optical Glass Layers */}
                <div className="di-meniscus" aria-hidden="true" />
                <div className="di-brushed" aria-hidden="true" />
                <div className="di-cursor-sheen" aria-hidden="true" />

                {/* Variable-speed diagonal brushed sheen + rim comet on every morph */}
                {morphSeq > 0 && (
                  <div key={`sweep-${morphSeq}`} className="di-liquid-sweep" aria-hidden="true" />
                )}
                {morphSeq > 0 && (
                  <div key={`comet-${morphSeq}`} className="di-rim-comet" aria-hidden="true" />
                )}

                <div className="di-fresnel-rim" aria-hidden="true" />

                <AnimatePresence>
                  {isWorking && (
                    <motion.div
                      key="halo-ring"
                      className="di-halo"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.3 }}
                    />
                  )}
                </AnimatePresence>

                {/* Interior: cross-faded with crisp blur choreography */}
                <AnimatePresence initial={false}>
                  {!expanded ? (
                    <motion.div
                      key="pill-face"
                      className="di-pill-inner"
                      initial={{ opacity: 0, scale: 0.9, filter: 'blur(4px)' }}
                      animate={{
                        opacity: 1,
                        scale: 1,
                        filter: 'blur(0px)',
                        transition: { duration: 0.24, delay: 0.14, ease: LIQUID_EASE },
                      }}
                      exit={{
                        opacity: 0,
                        scale: 0.92,
                        filter: 'blur(5px)',
                        transition: { duration: 0.11, ease: 'easeOut' },
                      }}
                      onPointerDown={beginDrag}
                      onDoubleClick={() => void api.resetOffset()}
                      onClick={() => {
                        if (dragRef.current.moved) return;
                        setShowArrivalHint(false);
                        api.setExpanded(true);
                      }}
                      title="点击展开 (Alt+P) · 拖动调整位置 · 双击居中 · Alt+E 捕获当前草稿"
                    >
                      <span className="di-pill-grip" aria-hidden="true">
                        <GripVertical size={12} />
                      </span>
                      <motion.span
                        className="di-orb"
                        animate={isWorking ? { rotate: 360 } : { rotate: 0 }}
                        transition={isWorking ? { repeat: Infinity, duration: 2.4, ease: 'linear' } : { duration: 0.3 }}
                      >
                        <Sparkles size={11} />
                      </motion.span>
                      <span className="di-pill-label">语镜</span>
                      <span className="di-pill-app-dot" title={`正在伴随 ${targetApp}`} />
                      <span className="di-kbd">Alt+E</span>
                    </motion.div>
                  ) : (
                    <motion.div
                      key="card-face"
                      className="di-card-content"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1, transition: { duration: 0.22, delay: 0.04 } }}
                      exit={{ opacity: 0, filter: 'blur(5px)', transition: { duration: 0.12, ease: 'easeOut' } }}
                    >
                      {/* Header cascade */}
                      <motion.div
                        className="di-card-head"
                        initial={{ opacity: 0, y: 10, filter: 'blur(5px)' }}
                        animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                        transition={{ duration: 0.36, delay: 0.07, ease: LIQUID_EASE }}
                      >
                        <div
                          className="di-drag-zone"
                          onPointerDown={beginDrag}
                          onDoubleClick={() => void api.resetOffset()}
                          title="拖动调整位置 · 双击恢复居中"
                        >
                          <GripVertical size={13} style={{ color: 'var(--pl-text-muted)' }} />
                          <span className="di-orb" style={{ width: 22, height: 22 }}>
                            <Sparkles size={12} />
                          </span>
                          <span className="pl-brand-title">
                            语镜
                            <span style={{ fontWeight: 450, fontSize: 11, color: 'var(--pl-text-muted)', marginLeft: 5 }}>
                              Prompt Lens
                            </span>
                          </span>
                          <span className="di-target-pill">
                            <span className="di-target-dot" />
                            伴随 · {targetApp}
                          </span>
                          {capturedMode && (
                            <span className="di-captured-badge">已捕获草稿</span>
                          )}
                        </div>

                        <div className="pl-header-actions">
                          <button
                            type="button"
                            className={`pl-mode-badge${settings.effectiveMode === 'live' ? ' is-live' : ''}`}
                            onClick={() => setSettingsOpen(true)}
                            title="切换 Demo / Live LLM 引擎"
                          >
                            <span className="pl-mode-dot" />
                            {settings.effectiveMode === 'live' ? 'Live' : 'Demo'}
                          </button>
                          <button
                            type="button"
                            className="pl-icon-btn"
                            onClick={toggleDockMode}
                            title={prefs.dockMode === 'smart' ? '智能伴随（点击改为始终悬浮）' : '始终悬浮（点击改为智能伴随）'}
                            style={{ color: prefs.dockMode === 'always' ? 'var(--pl-accent)' : undefined }}
                          >
                            <Pin size={14} />
                          </button>
                          <button
                            type="button"
                            className="pl-icon-btn"
                            onClick={() => setSettingsOpen(true)}
                            title="引擎与 API 设置"
                          >
                            <Settings2 size={14} />
                          </button>
                          <button
                            type="button"
                            className="pl-icon-btn"
                            onClick={() => api.setExpanded(false)}
                            title="收起为悬浮胶囊 (Esc)"
                          >
                            <Minimize2 size={14} />
                          </button>
                        </div>
                      </motion.div>

                      {/* Body cascade */}
                      <motion.div
                        className="di-card-body"
                        initial={{ opacity: 0, y: 14, filter: 'blur(6px)' }}
                        animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                        transition={{ duration: 0.42, delay: 0.11, ease: LIQUID_EASE }}
                      >
                        <div className="pl-domain-row">
                          <div className="pl-segmented" role="tablist">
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
                                      layoutId="di-domain-pill"
                                      className="pl-seg-indicator"
                                      transition={{ type: 'spring', stiffness: 540, damping: 36 }}
                                    />
                                  )}
                                  {tab.label}
                                </button>
                              );
                            })}
                          </div>

                          <div className="pl-presets" style={{ gap: 4 }}>
                            {presets.slice(0, 2).map((p) => (
                              <button
                                key={p.id}
                                type="button"
                                className="pl-preset-pill"
                                onClick={() => {
                                  setInputText(p.prompt);
                                  setDomain(p.domain);
                                  setCapturedMode(false);
                                  void handleExpand(p.prompt, p.domain);
                                }}
                              >
                                {p.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="pl-composer">
                          <textarea
                            ref={textareaRef}
                            className="pl-textarea"
                            placeholder="输入简短想法，或在宿主输入框按 Alt+E 直接捕获…"
                            value={inputText}
                            onChange={(e) => setInputText(e.target.value)}
                            onKeyDown={(e) => {
                              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                                e.preventDefault();
                                if (segments.length > 0 && !e.shiftKey) {
                                  void handlePasteBack();
                                } else {
                                  void handleExpand();
                                }
                              }
                            }}
                          />
                          <div className="pl-composer-foot">
                            <span className="pl-hint">
                              {segments.length > 0 ? 'Ctrl+Enter 填入 · Ctrl+Shift+Enter 重扩' : 'Ctrl+Enter 扩写标注'}
                            </span>
                            <button
                              type="button"
                              className="pl-btn-primary"
                              disabled={expanding || !inputText.trim()}
                              onClick={() => void handleExpand()}
                            >
                              {expanding ? <Loader2 size={13} className="pl-spin" /> : <Sparkles size={13} />}
                              {segments.length > 0 ? '重新扩写' : '扩写并标注'}
                            </button>
                          </div>
                        </div>

                        <AnimatePresence>
                          {banner && (
                            <motion.div
                              className="pl-alert"
                              initial={{ opacity: 0, y: -4 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={{ opacity: 0, y: -4 }}
                            >
                              <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: 1 }} />
                              <span>{banner}</span>
                            </motion.div>
                          )}
                        </AnimatePresence>

                        {hasPrompt && (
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
                        )}

                        <AnimatePresence>
                          {statusNotice && (
                            <motion.div
                              className="pl-status-toast"
                              style={{ padding: 0 }}
                              initial={{ opacity: 0, y: 3 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={{ opacity: 0 }}
                            >
                              {statusNotice}
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </motion.div>

                      {/* Bottom cascade: 3-state Polish Bar + CTA Footer */}
                      <motion.div
                        initial={{ opacity: 0, y: 12, filter: 'blur(4px)' }}
                        animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                        transition={{ duration: 0.38, delay: 0.16, ease: LIQUID_EASE }}
                      >
                        <div className="pl-polish-bar">
                          <div className="pl-polish-left">
                            <span className="pl-polish-label">
                              <Wand2 size={12} />
                              一致性润色
                            </span>
                            <div className="pl-segmented pl-polish-seg" role="radiogroup">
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
                                        layoutId="di-polish-pill"
                                        className="pl-seg-indicator"
                                        transition={{ type: 'spring', stiffness: 540, damping: 36 }}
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
                                onClick={() => void runPolish(segments, false)}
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

                        <div className="pl-footer">
                          <button
                            type="button"
                            className="pl-btn-ghost"
                            disabled={!assemblePrompt && !inputText.trim()}
                            onClick={() => void handleCopy()}
                          >
                            {copied ? <Check size={13} /> : <Copy size={13} />}
                            {copied ? '已复制' : '复制'}
                          </button>

                          <motion.button
                            type="button"
                            whileTap={{ scale: 0.96 }}
                            className="pl-btn-primary"
                            disabled={!assemblePrompt && !inputText.trim()}
                            onClick={() => void handlePasteBack()}
                            style={{ padding: '7px 14px', borderRadius: 11 }}
                          >
                            {pasted ? <Check size={13} /> : <ArrowUpRight size={13} />}
                            {pasted ? '已填入' : capturedMode ? `替换回 ${targetApp}` : `填入 ${targetApp}`}
                          </motion.button>
                        </div>
                      </motion.div>

                      <AnimatePresence>
                        {settingsOpen && (
                          <SettingsDrawer
                            settings={settings}
                            onSave={async (input) => {
                              const updated = await api.saveSettings(input);
                              setSettings(updated);
                              setPolishMode(updated.polishMode ?? 'manual');
                              setBanner(null);
                              flashNotice(`设置已保存 · ${updated.effectiveMode === 'live' ? 'Live LLM' : 'Demo'}`);
                              return updated;
                            }}
                            onTest={(input) => api.testConnection(input)}
                            onClose={() => setSettingsOpen(false)}
                          />
                        )}
                      </AnimatePresence>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Liquid Glass Term Popover mounted outside vessel overflow */}
        <AnimatePresence>
          {expanded && activeTerm && activePopover && (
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
      </div>
    </MotionConfig>
  );
}

export default CompanionApp;
