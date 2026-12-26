import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Check, Loader2, RefreshCw, RotateCcw, Sparkles, X } from 'lucide-react';
import type { TermOption, TermSegment } from '../shared/types.js';

interface TermPopoverProps {
  term: TermSegment;
  anchorRect: DOMRect;
  loading: boolean;
  onSelect: (option: TermOption) => void;
  onCustomSubmit: (value: string) => void;
  onResetOriginal: () => void;
  onRefresh: () => void;
  onClose: () => void;
}

export function TermPopover({
  term,
  anchorRect,
  loading,
  onSelect,
  onCustomSubmit,
  onResetOriginal,
  onRefresh,
  onClose,
}: TermPopoverProps) {
  const popRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [customValue, setCustomValue] = useState('');
  const [focusedIdx, setFocusedIdx] = useState(() => {
    const idx = term.options.findIndex((o) => o.label === term.value);
    return idx >= 0 ? idx : 0;
  });
  const [pos, setPos] = useState<{ top: number; left: number; originY: 'top' | 'bottom' }>({
    top: anchorRect.bottom + 6,
    left: anchorRect.left,
    originY: 'top',
  });

  useLayoutEffect(() => {
    const pop = popRef.current;
    const popWidth = pop?.offsetWidth || 292;
    const popHeight = pop?.offsetHeight || 280;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const pad = 10;

    let left = anchorRect.left;
    if (left + popWidth > vw - pad) {
      left = Math.max(pad, vw - popWidth - pad);
    }
    if (left < pad) left = pad;

    const spaceBelow = vh - anchorRect.bottom - pad;
    const spaceAbove = anchorRect.top - pad;
    let top = anchorRect.bottom + 6;
    let originY: 'top' | 'bottom' = 'top';

    if (spaceBelow < Math.min(popHeight, 260) && spaceAbove > spaceBelow) {
      top = Math.max(pad, anchorRect.top - popHeight - 6);
      originY = 'bottom';
    } else if (top + popHeight > vh - pad) {
      top = Math.max(pad, vh - popHeight - pad);
    }

    setPos({ top, left, originY });
  }, [anchorRect, term.options.length, loading]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (document.activeElement === inputRef.current) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setFocusedIdx((prev) => (term.options.length ? (prev + 1) % term.options.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setFocusedIdx((prev) =>
          term.options.length ? (prev - 1 + term.options.length) % term.options.length : 0,
        );
      } else if (e.key === 'Enter' && term.options[focusedIdx]) {
        e.preventDefault();
        onSelect(term.options[focusedIdx]);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [focusedIdx, onClose, onSelect, term.options]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = customValue.trim();
    if (!cleaned) return;
    onCustomSubmit(cleaned);
    setCustomValue('');
  };

  const isModified = term.value !== term.originalValue;

  return (
    <>
      <div className="pl-popover-backdrop" data-pl-interactive="true" onClick={onClose} />
      <motion.div
        ref={popRef}
        data-pl-interactive="true"
        className={`pl-popover cat-${term.category}`}
        style={{
          top: pos.top,
          left: pos.left,
          transformOrigin: pos.originY === 'top' ? 'top left' : 'bottom left',
        }}
        initial={{ opacity: 0, scale: 0.92, y: pos.originY === 'top' ? -8 : 8, filter: 'blur(4px)' }}
        animate={{ opacity: 1, scale: 1, y: 0, filter: 'blur(0px)' }}
        exit={{ opacity: 0, scale: 0.94, y: pos.originY === 'top' ? -5 : 5, filter: 'blur(3px)' }}
        transition={{ type: 'spring', stiffness: 460, damping: 32, mass: 0.72 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="pl-popover-head">
          <div className="pl-popover-title">
            <span className="pl-popover-cat-badge">{term.categoryLabel}</span>
            <span className="pl-popover-orig" title={`原词：${term.originalValue}`}>
              {isModified ? `原：${term.originalValue}` : term.originalValue}
            </span>
          </div>
          <button type="button" className="pl-icon-btn" onClick={onClose} aria-label="关闭菜单">
            <X size={14} />
          </button>
        </div>

        <div className="pl-popover-list" role="listbox">
          {loading && term.options.length === 0 ? (
            <div style={{ padding: '18px 12px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7, color: 'var(--pl-text-secondary)', fontSize: 12 }}>
              <Loader2 size={14} className="pl-spin" />
              <span>正在生成同维度备选术语…</span>
            </div>
          ) : (
            term.options.map((opt, idx) => {
              const isCurrent = opt.label === term.value;
              const isFocused = idx === focusedIdx;
              return (
                <button
                  key={`${opt.label}-${idx}`}
                  type="button"
                  role="option"
                  aria-selected={isCurrent}
                  className={`pl-option-item${isCurrent ? ' is-current' : ''}${isFocused ? ' is-focused' : ''}`}
                  onMouseEnter={() => setFocusedIdx(idx)}
                  onClick={() => onSelect(opt)}
                >
                  {isFocused && (
                    <motion.span
                      layoutId="pl-opt-hover"
                      className="pl-option-hover-bg"
                      transition={{ type: 'spring', stiffness: 560, damping: 38, mass: 0.6 }}
                    />
                  )}
                  <div className="pl-option-top">
                    <span>{opt.label}</span>
                    {isCurrent && <Check size={13} />}
                  </div>
                  {opt.brief && <span className="pl-option-brief">{opt.brief}</span>}
                </button>
              );
            })
          )}
        </div>

        <div className="pl-popover-foot">
          <form className="pl-custom-form" onSubmit={handleSubmit}>
            <input
              ref={inputRef}
              className="pl-input"
              placeholder="自行输入替换词…"
              value={customValue}
              onChange={(e) => setCustomValue(e.target.value)}
            />
            <button type="submit" className="pl-btn-primary" disabled={!customValue.trim()}>
              <Sparkles size={12} />
              替换
            </button>
          </form>

          <div className="pl-popover-actions">
            <button
              type="button"
              className="pl-btn-subtle"
              onClick={onRefresh}
              disabled={loading}
            >
              <RefreshCw size={11} className={loading ? 'pl-spin' : ''} />
              换一批
            </button>
            {isModified ? (
              <button type="button" className="pl-btn-subtle" onClick={onResetOriginal}>
                <RotateCcw size={11} />
                恢复原词
              </button>
            ) : (
              <span className="pl-hint">↑↓ 选择 · Enter 确认</span>
            )}
          </div>
        </div>
      </motion.div>
    </>
  );
}
