import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';

const DOCK_LINKS = [
  {
    to: '/',
    label: 'Discover',
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <circle cx="12" cy="12" r="9" />
        <polygon points="10,14 14,10 15.5,8.5 8.5,15.5" />
      </svg>
    )
  },
  {
    to: '/search',
    label: 'Search',
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <circle cx="11" cy="11" r="7" />
        <line x1="20" y1="20" x2="16.2" y2="16.2" />
      </svg>
    )
  },
  {
    to: '/profile',
    label: 'Profile',
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <circle cx="12" cy="8" r="4" />
        <path d="M4 20c0-3.5 3.6-5.5 8-5.5s8 2 8 5.5" />
      </svg>
    )
  }
];

function isDockItemActive(pathname: string, to: string): boolean {
  if (to === '/') return pathname === '/';
  if (to === '/profile') {
    return (
      pathname.startsWith('/profile') ||
      pathname.startsWith('/settings') ||
      pathname.startsWith('/watch-later') ||
      pathname.startsWith('/legal')
    );
  }
  return pathname.startsWith(to);
}

export function FloatingDock() {
  const { pathname } = useLocation();
  const isWatch = pathname.startsWith('/watch/');
  const activeIndex = isWatch ? -1 : DOCK_LINKS.findIndex((item) => isDockItemActive(pathname, item.to));

  const dockRef = useRef<HTMLElement | null>(null);
  const itemRefs = useRef<Array<HTMLAnchorElement | null>>([]);
  const hasVisiblePillRef = useRef(false);
  const activeIndexRef = useRef(activeIndex);
  activeIndexRef.current = activeIndex;
  const lastDockSizeRef = useRef('');
  const slidingUntilRef = useRef(0);
  const tapTimerRef = useRef<number | null>(null);

  const [tappedIndex, setTappedIndex] = useState<number | null>(null);
  const [pill, setPill] = useState<{ x: number; width: number; visible: boolean; animate: boolean }>({
    x: 0,
    width: 0,
    visible: false,
    animate: false
  });

  const syncPill = (idx: number, animate: boolean) => {
    if (idx < 0) {
      hasVisiblePillRef.current = false;
      slidingUntilRef.current = 0;
      setPill((prev) => (prev.visible ? { ...prev, visible: false, animate: false } : prev));
      return;
    }
    const el = itemRefs.current[idx];
    if (!el || el.offsetWidth <= 0) return;
    const shouldAnimate = animate && hasVisiblePillRef.current;
    hasVisiblePillRef.current = true;
    if (shouldAnimate) {
      slidingUntilRef.current = performance.now() + 360;
    }
    setPill({
      x: el.offsetLeft,
      width: el.offsetWidth,
      visible: true,
      animate: shouldAnimate
    });
  };

  useLayoutEffect(() => {
    const dockEl = dockRef.current;
    if (dockEl) {
      lastDockSizeRef.current = `${dockEl.offsetWidth}x${dockEl.offsetHeight}`;
    }
    syncPill(activeIndex, true);
  }, [activeIndex, isWatch]);

  useEffect(() => {
    const dockEl = dockRef.current;
    if (!dockEl || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      const nextSize = `${dockEl.offsetWidth}x${dockEl.offsetHeight}`;
      if (nextSize === lastDockSizeRef.current) return;
      lastDockSizeRef.current = nextSize;
      const keepSlide = performance.now() < slidingUntilRef.current;
      syncPill(activeIndexRef.current, keepSlide);
    });
    ro.observe(dockEl);
    return () => ro.disconnect();
  }, [isWatch]);

  useEffect(() => {
    return () => {
      if (tapTimerRef.current !== null) window.clearTimeout(tapTimerRef.current);
    };
  }, []);

  if (isWatch) return null;

  const triggerTapFlash = (idx: number) => {
    setTappedIndex(idx);
    if (tapTimerRef.current !== null) window.clearTimeout(tapTimerRef.current);
    tapTimerRef.current = window.setTimeout(() => setTappedIndex(null), 260);
  };

  return (
    <>
      <div className="floating-dock-scrim" aria-hidden="true" />
      <div className="floating-dock-wrap">
        <nav ref={dockRef} className="floating-dock" aria-label="Primary navigation">
          <span
            aria-hidden="true"
            className={`floating-dock-pill ${pill.animate ? 'is-animated' : ''}`}
            style={{
              width: pill.width,
              transform: `translate3d(${pill.x}px, 0, 0)`,
              opacity: pill.visible ? 1 : 0
            }}
          />
          {DOCK_LINKS.map((item, idx) => {
            const active = idx === activeIndex;
            const tapping = idx === tappedIndex;
            return (
              <Link
                key={item.to}
                ref={(el) => {
                  itemRefs.current[idx] = el;
                }}
                to={item.to}
                className={`dock-item ${active ? 'active' : ''} ${tapping ? 'is-tapping' : ''}`}
                onClick={() => triggerTapFlash(idx)}
              >
                <span className="dock-icon-wrap" aria-hidden="true">
                  {item.icon}
                </span>
                <span className="dock-label">{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    </>
  );
}
