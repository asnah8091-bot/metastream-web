import { useEffect, useLayoutEffect, useRef, useState } from 'react';

export interface SegmentedOption<T extends string> {
  id: T;
  label: string;
}

interface Props<T extends string> {
  options: Array<SegmentedOption<T>>;
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
  className?: string;
  size?: 'sm' | 'md';
}

export function SegmentedPillTabs<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  className = '',
  size = 'md'
}: Props<T>) {
  const activeIndex = options.findIndex((o) => o.id === value);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const hasVisibleRef = useRef(false);
  const activeIdxRef = useRef(activeIndex);
  activeIdxRef.current = activeIndex;
  const lastSizeRef = useRef('');
  const slidingUntilRef = useRef(0);
  const tapTimerRef = useRef<number | null>(null);

  const [tappedIdx, setTappedIdx] = useState<number | null>(null);
  const [pill, setPill] = useState<{ x: number; width: number; visible: boolean; animate: boolean }>({
    x: 0,
    width: 0,
    visible: false,
    animate: false
  });

  const syncPill = (idx: number, animate: boolean) => {
    if (idx < 0) {
      hasVisibleRef.current = false;
      slidingUntilRef.current = 0;
      setPill((prev) => (prev.visible ? { ...prev, visible: false, animate: false } : prev));
      return;
    }
    const btn = btnRefs.current[idx];
    if (!btn || btn.offsetWidth <= 0) return;
    const shouldAnimate = animate && hasVisibleRef.current;
    hasVisibleRef.current = true;
    if (shouldAnimate) {
      slidingUntilRef.current = performance.now() + 340;
    }
    setPill({
      x: btn.offsetLeft,
      width: btn.offsetWidth,
      visible: true,
      animate: shouldAnimate
    });
  };

  useLayoutEffect(() => {
    const track = trackRef.current;
    if (track) {
      lastSizeRef.current = `${track.offsetWidth}x${track.offsetHeight}`;
    }
    syncPill(activeIndex, true);
  }, [activeIndex, options.length]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      const nextSize = `${track.offsetWidth}x${track.offsetHeight}`;
      if (nextSize === lastSizeRef.current) return;
      lastSizeRef.current = nextSize;
      const keepSlide = performance.now() < slidingUntilRef.current;
      syncPill(activeIdxRef.current, keepSlide);
    });
    ro.observe(track);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    return () => {
      if (tapTimerRef.current !== null) window.clearTimeout(tapTimerRef.current);
    };
  }, []);

  const handleSelect = (idx: number, id: T) => {
    setTappedIdx(idx);
    if (tapTimerRef.current !== null) window.clearTimeout(tapTimerRef.current);
    tapTimerRef.current = window.setTimeout(() => setTappedIdx(null), 240);
    onChange(id);
  };

  return (
    <div
      ref={trackRef}
      className={`seg-dock seg-dock-${size} ${className}`.trim()}
      role="tablist"
      aria-label={ariaLabel}
    >
      <span
        aria-hidden="true"
        className={`seg-dock-pill ${pill.animate ? 'is-animated' : ''}`}
        style={{
          width: pill.width,
          transform: `translate3d(${pill.x}px, 0, 0)`,
          opacity: pill.visible ? 1 : 0
        }}
      />
      {options.map((opt, idx) => {
        const active = idx === activeIndex;
        const tapping = idx === tappedIdx;
        return (
          <button
            key={opt.id}
            ref={(el) => {
              btnRefs.current[idx] = el;
            }}
            type="button"
            role="tab"
            aria-selected={active}
            className={`seg-dock-btn ${active ? 'active' : ''} ${tapping ? 'is-tapping' : ''}`}
            onClick={() => handleSelect(idx, opt.id)}
          >
            <span className="seg-dock-label">{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
