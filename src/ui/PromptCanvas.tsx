import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronDown, RotateCcw } from 'lucide-react';
import type {
  DetectedDomain,
  PromptSegment,
  TermCategory,
  TermSegment,
} from '../shared/types.js';

interface PromptCanvasProps {
  segments: PromptSegment[];
  detectedDomain: DetectedDomain;
  loading: boolean;
  polishing: boolean;
  modifiedCount: number;
  activeTermId: string | null;
  onOpenTerm: (term: TermSegment, rect: DOMRect) => void;
  onResetAll: () => void;
}

const DOMAIN_LABELS: Record<DetectedDomain, string> = {
  image: '生图视觉',
  code: '编程架构',
  writing: '写作策划',
};

export function PromptCanvas({
  segments,
  detectedDomain,
  loading,
  polishing,
  modifiedCount,
  activeTermId,
  onOpenTerm,
  onResetAll,
}: PromptCanvasProps) {
  const [hoveredTermId, setHoveredTermId] = useState<string | null>(null);
  const [highlightCat, setHighlightCat] = useState<TermCategory | null>(null);
  const [pulsedIds, setPulsedIds] = useState<Record<string, boolean>>({});
  const prevTermValuesRef = useRef<Record<string, string>>({});

  useEffect(() => {
    const nextMap: Record<string, string> = {};
    const changed: string[] = [];
    for (const seg of segments) {
      if (seg.type !== 'term') continue;
      nextMap[seg.id] = seg.value;
      const prev = prevTermValuesRef.current[seg.id];
      if (prev !== undefined && prev !== seg.value) {
        changed.push(seg.id);
      }
    }
    prevTermValuesRef.current = nextMap;
    if (changed.length > 0) {
      setPulsedIds((p) => {
        const copy = { ...p };
        changed.forEach((id) => (copy[id] = true));
        return copy;
      });
      const timer = window.setTimeout(() => {
        setPulsedIds((p) => {
          const copy = { ...p };
          changed.forEach((id) => delete copy[id]);
          return copy;
        });
      }, 520);
      return () => window.clearTimeout(timer);
    }
  }, [segments]);

  // Deduplicated category legend
  const categories = Array.from(
    new Map(
      segments
        .filter((s): s is TermSegment => s.type === 'term')
        .map((t) => [t.category, { category: t.category, label: t.categoryLabel }]),
    ).values(),
  );

  return (
    <motion.section
      className="pl-stage"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: 'easeOut' }}
    >
      <div className="pl-stage-head">
        <div className="pl-stage-meta">
          <span>可视化扩写</span>
          <span className="pl-domain-tag">{DOMAIN_LABELS[detectedDomain]}</span>
        </div>

        <AnimatePresence>
          {modifiedCount > 0 && (
            <motion.div
              className="pl-stage-tools"
              initial={{ opacity: 0, x: 8, scale: 0.94 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 8, scale: 0.94 }}
              transition={{ duration: 0.18 }}
            >
              <button
                type="button"
                className="pl-btn-subtle"
                onClick={onResetAll}
                disabled={polishing}
              >
                <RotateCcw size={11} />
                还原 ({modifiedCount})
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {!loading && categories.length > 0 && (
        <div className="pl-legend">
          {categories.map((cat) => (
            <button
              key={cat.category}
              type="button"
              className={`pl-legend-pill cat-${cat.category}${highlightCat === cat.category ? ' is-active' : ''}`}
              onMouseEnter={() => setHighlightCat(cat.category)}
              onMouseLeave={() => setHighlightCat(null)}
              onClick={() => setHighlightCat((prev) => (prev === cat.category ? null : cat.category))}
            >
              <span className="pl-legend-dot" />
              {cat.label}
            </button>
          ))}
          <span className="pl-hint" style={{ marginLeft: 'auto' }}>点击色块展开替换菜单</span>
        </div>
      )}

      {loading ? (
        <div className="pl-skeleton" aria-label="正在扩写与标注专业术语">
          <div className="pl-skel-line" style={{ width: '92%' }} />
          <div className="pl-skel-line" style={{ width: '78%' }} />
          <div className="pl-skel-line" style={{ width: '85%' }} />
          <div className="pl-skel-line" style={{ width: '52%' }} />
        </div>
      ) : (
        <motion.div className="pl-canvas-text" layout>
          {segments.map((seg) => {
            if (seg.type === 'text') {
              return <span key={seg.id}>{seg.value}</span>;
            }

            const isSelected = activeTermId === seg.id;
            const isModified = seg.value !== seg.originalValue;
            const isDimmed = Boolean(highlightCat && highlightCat !== seg.category);
            const isPulsed = Boolean(pulsedIds[seg.id]);
            const showTip = hoveredTermId === seg.id && !isSelected && Boolean(seg.brief);

            return (
              <motion.span
                key={seg.id}
                layout
                transition={{ type: 'spring', stiffness: 460, damping: 35, mass: 0.72 }}
                className={`pl-chip-wrap cat-${seg.category}`}
                onMouseEnter={() => setHoveredTermId(seg.id)}
                onMouseLeave={() => setHoveredTermId((prev) => (prev === seg.id ? null : prev))}
              >
                <motion.button
                  type="button"
                  layout
                  whileHover={{ y: -1, scale: 1.015 }}
                  whileTap={{ scale: 0.96 }}
                  transition={{ type: 'spring', stiffness: 540, damping: 32 }}
                  className={`pl-chip${isSelected ? ' is-selected' : ''}${isDimmed ? ' is-dimmed' : ''}${isPulsed ? ' is-pulsed' : ''}`}
                  onClick={(e) => {
                    setHoveredTermId(null);
                    const rect = e.currentTarget.getBoundingClientRect();
                    onOpenTerm(seg, rect);
                  }}
                >
                  {isModified && <span className="pl-chip-mod-dot" title="已修改" />}
                  <span>{seg.value}</span>
                  <ChevronDown size={12} className="pl-chip-chevron" />
                </motion.button>

                <AnimatePresence>
                  {showTip && (
                    <motion.span
                      className="pl-chip-tooltip"
                      initial={{ opacity: 0, y: 4, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 3, scale: 0.97 }}
                      transition={{ duration: 0.13 }}
                    >
                      <span className="pl-tooltip-cat">[{seg.categoryLabel}]</span>
                      {seg.brief}
                    </motion.span>
                  )}
                </AnimatePresence>
              </motion.span>
            );
          })}
        </motion.div>
      )}
    </motion.section>
  );
}
