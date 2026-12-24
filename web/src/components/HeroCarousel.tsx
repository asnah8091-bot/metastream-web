import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type WheelEvent as ReactWheelEvent
} from 'react';
import { Link } from 'react-router-dom';
import {
  formatReleaseDisplayDate,
  getQualityBadge,
  isOngoingSeriesItem,
  isRecentlyAddedItem,
  isUpcomingMedia,
  type MediaItem
} from '@metaserch/shared';
import { ProgressiveBlur } from './ProgressiveBlur';

export interface HeroCarouselBuilderProps {
  /** Number of slides for generic PageView mode. */
  itemCount: number;
  /** Builder called for the active wrapped slide index. */
  itemBuilder: (index: number) => ReactNode;
  items?: undefined;
  loading?: boolean;
  /** Root container class override (defaults to hero-billboard). */
  className?: string;
  /** Accessible carousel label. */
  ariaLabel?: string;
  /** Autoplay interval in ms. Defaults to 4000 (4s). */
  autoplayIntervalMs?: number;
  /** Bottom inset class or style modifier for progress dots placement. */
  dotsPlacement?: 'hero' | 'compact';
}

export interface HeroCarouselMediaProps {
  items: MediaItem[];
  loading?: boolean;
  itemCount?: undefined;
  itemBuilder?: undefined;
  className?: string;
  ariaLabel?: string;
  autoplayIntervalMs?: number;
  dotsPlacement?: 'hero' | 'compact';
}

export type HeroCarouselProps = HeroCarouselBuilderProps | HeroCarouselMediaProps;

const SWIPE_THRESHOLD_PX = 42;
const DEFAULT_AUTOPLAY_MS = 4000;
const ARROW_MIN_WIDTH_PX = 700;

function FeaturedMediaSlide({ current }: { current: MediaItem }) {
  const isAniListOnly = current.tmdbId <= 0 && Boolean(current.aniListId);
  const targetId = current.tmdbId > 0 ? current.tmdbId : (current.aniListId || current.id);
  const typePath = isAniListOnly ? 'anilist' : String(current.mediaType).toLowerCase();
  const yearText = current.releaseDate ? current.releaseDate.slice(0, 4) : '';
  const genreText = (current.genres ?? []).filter(Boolean).slice(0, 2).join(', ');
  const overviewText = (current.overview ?? '').trim();
  const heroSrc = current.backdropUrl || current.posterUrl;
  const isUpcoming = isUpcomingMedia(current);
  const isOngoing = !isUpcoming && isOngoingSeriesItem(current);
  const isRecentlyAdded = !isUpcoming && isRecentlyAddedItem(current);
  const qualityBadge = !isUpcoming ? getQualityBadge(current) : '';
  const upcomingDateText = isUpcoming ? formatReleaseDisplayDate(current.releaseDate) : '';

  return (
    <>
      <div className="hero-bg-frame">
        <ProgressiveBlur startFraction={0.8} maxSigma={25} layers={7}>
          <img
            className="hero-bg"
            src={heroSrc}
            alt={current.title}
            draggable={false}
            decoding="async"
            fetchPriority="high"
          />
        </ProgressiveBlur>
      </div>
      <div className="hero-billboard-gradient">
        <div className="hero-content-inner">
          <div className="hero-text-stack">
            {current.logoUrl ? (
              <img
                src={current.logoUrl}
                alt={current.title}
                draggable={false}
                style={{ maxWidth: 290, maxHeight: 82, objectFit: 'contain', objectPosition: 'left bottom', alignSelf: 'flex-start' }}
              />
            ) : (
              <h1 style={{ margin: 0, fontSize: 'clamp(1.65rem, 3.6vw, 2.55rem)', fontWeight: 900, lineHeight: 1.05, textShadow: '0 2px 10px rgba(0,0,0,0.85)' }}>
                {current.title}
              </h1>
            )}

            <div className="hero-meta-row">
              {isUpcoming ? (
                <span className="badge badge-upcoming">
                  {upcomingDateText ? `UPCOMING • ${upcomingDateText}` : 'UPCOMING'}
                </span>
              ) : isOngoing ? (
                <span className="badge badge-ongoing">ONGOING</span>
              ) : qualityBadge ? (
                <span className={`badge ${qualityBadge === '4K UHD' ? 'badge-4k' : 'badge-cam'}`}>{qualityBadge}</span>
              ) : null}
              {isRecentlyAdded && <span className="badge badge-recent">RECENTLY ADDED</span>}
              {current.voteAverage >= 0.1 && (
                <span className="hero-meta-rating">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="#FFC83D" aria-hidden="true">
                    <polygon points="12,2 15,9 22,9.5 16.5,14 18.2,21 12,17.2 5.8,21 7.5,14 2,9.5 9,9" />
                  </svg>
                  {current.voteAverage.toFixed(1)}
                </span>
              )}
              {yearText && <span className="hero-meta-item">{yearText}</span>}
              {genreText ? (
                <span className="hero-meta-item">{genreText}</span>
              ) : (
                <span className="hero-meta-item">{String(current.mediaType).toUpperCase()}</span>
              )}
            </div>

            {overviewText && <p className="hero-overview">{overviewText}</p>}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, maxWidth: 440, marginTop: 2 }}>
              {isUpcoming ? (
                <Link
                  to={`/detail/${typePath}/${targetId}`}
                  state={{ mediaItem: current }}
                  className="pill-btn glass hero-action-btn"
                  style={{ padding: '11px 16px', fontSize: '0.92rem', borderColor: 'rgba(25, 198, 230, 0.65)', color: 'var(--accent-cyan)' }}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                    <path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
                    <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                  </svg>
                  Upcoming
                </Link>
              ) : (
                <Link
                  to={`/watch/${typePath}/${targetId}`}
                  state={{ mediaItem: current }}
                  className="pill-btn primary hero-action-btn"
                  style={{ padding: '11px 16px', fontSize: '0.92rem' }}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                    <polygon points="6,4 20,12 6,20" />
                  </svg>
                  Watch Now
                </Link>
              )}
              <Link
                to={`/detail/${typePath}/${targetId}`}
                state={{ mediaItem: current }}
                className="pill-btn glass hero-action-btn"
                style={{ padding: '11px 16px', fontSize: '0.92rem' }}
              >
                Details
              </Link>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

export function HeroCarousel(props: HeroCarouselProps) {
  const {
    loading = false,
    className = 'hero-billboard',
    ariaLabel = 'Featured media carousel',
    autoplayIntervalMs = DEFAULT_AUTOPLAY_MS,
    dotsPlacement = 'hero'
  } = props;

  const isBuilderMode = typeof props.itemBuilder === 'function';
  const totalCount = isBuilderMode ? Math.max(0, props.itemCount) : Math.max(0, props.items?.length ?? 0);

  const [index, setIndex] = useState(0);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [isDragging, setIsDragging] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [containerWidth, setContainerWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1024
  );

  const rootRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const activeFillRef = useRef<HTMLSpanElement | null>(null);
  const dragStartRef = useRef<{ x: number; y: number; pointerId: number } | null>(null);
  const suppressClickRef = useRef(false);
  const wheelLockUntilRef = useRef(0);
  const elapsedMsRef = useRef(0);
  const preloadedUrlsRef = useRef<Set<string>>(new Set());

  const wrappedIndex = totalCount > 0 ? ((index % totalCount) + totalCount) % totalCount : 0;

  // Preload adjacent hero backdrops & logos so transitions never stutter on decode or network.
  useEffect(() => {
    if (isBuilderMode || !props.items || totalCount <= 1 || typeof Image === 'undefined') return;
    const offsets = [1, -1, 2];
    for (const off of offsets) {
      const target = props.items[(wrappedIndex + off + totalCount) % totalCount];
      if (!target) continue;
      for (const url of [target.backdropUrl || target.posterUrl, target.logoUrl]) {
        if (!url || preloadedUrlsRef.current.has(url)) continue;
        preloadedUrlsRef.current.add(url);
        const img = new Image();
        img.decoding = 'async';
        img.src = url;
      }
    }
  }, [isBuilderMode, props.items, totalCount, wrappedIndex]);

  const stepSlide = useCallback((delta: -1 | 1) => {
    if (totalCount <= 1) return;
    elapsedMsRef.current = 0;
    if (activeFillRef.current) {
      activeFillRef.current.style.transform = 'scaleX(0)';
    }
    setDirection(delta);
    setIndex((prev) => (prev + delta + totalCount) % totalCount);
  }, [totalCount]);

  const jumpToSlide = useCallback((target: number) => {
    if (totalCount <= 0) return;
    const clamped = ((target % totalCount) + totalCount) % totalCount;
    elapsedMsRef.current = 0;
    if (activeFillRef.current) {
      activeFillRef.current.style.transform = 'scaleX(0)';
    }
    setDirection(clamped >= wrappedIndex ? 1 : -1);
    setIndex(clamped);
  }, [totalCount, wrappedIndex]);

  useEffect(() => {
    if (totalCount > 0 && index >= totalCount) {
      elapsedMsRef.current = 0;
      setIndex(0);
    }
  }, [index, totalCount]);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 0) {
        setContainerWidth(w);
      } else if (typeof window !== 'undefined') {
        setContainerWidth(window.innerWidth);
      }
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const ro = new ResizeObserver(() => measure());
    ro.observe(el);
    return () => ro.disconnect();
  }, [totalCount, loading]);

  // 4-second progress dot fill timer: pauses while hovered or dragging, resumes on exit.
  useEffect(() => {
    if (totalCount <= 1 || isHovered || isDragging) return;
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.max(0, Math.min(250, now - lastTs));
      lastTs = now;
      elapsedMsRef.current += dt;
      const ratio = Math.min(1, elapsedMsRef.current / autoplayIntervalMs);
      if (activeFillRef.current) {
        activeFillRef.current.style.transform = `scaleX(${ratio})`;
      }
      if (elapsedMsRef.current >= autoplayIntervalMs) {
        elapsedMsRef.current = 0;
        if (activeFillRef.current) {
          activeFillRef.current.style.transform = 'scaleX(0)';
        }
        setDirection(1);
        setIndex((prev) => (prev + 1) % totalCount);
        return;
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [totalCount, wrappedIndex, isHovered, isDragging, autoplayIntervalMs]);

  if (loading && totalCount === 0) {
    return (
      <div className={`${className} skeleton-pulse`.trim()} aria-busy="true" aria-label="Loading featured titles">
        <div className="hero-loading-content">
          <div className="hero-loading-bar" style={{ width: 'min(280px, 60vw)', height: 32 }} />
          <div className="hero-loading-bar" style={{ width: 'min(190px, 42vw)', height: 14 }} />
          <div className="hero-loading-bar" style={{ width: 'min(360px, 78vw)', height: 14 }} />
        </div>
      </div>
    );
  }

  if (totalCount === 0) return null;

  const showDesktopArrows = totalCount > 1 && containerWidth >= ARROW_MIN_WIDTH_PX;
  const dotCount = totalCount;
  const currentProgressRatio = totalCount > 1 ? Math.min(1, elapsedMsRef.current / autoplayIntervalMs) : 0;
  const currentMediaItem = !isBuilderMode ? props.items?.[wrappedIndex] : undefined;

  const handlePointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (totalCount <= 1) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('a, button, input, select')) return;
    dragStartRef.current = { x: e.clientX, y: e.clientY, pointerId: e.pointerId };
    suppressClickRef.current = false;
    setIsDragging(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events in tests or unsupported environments.
    }
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    const start = dragStartRef.current;
    if (!start || start.pointerId !== e.pointerId) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.abs(dy) > Math.abs(dx) * 1.35 && Math.abs(dx) < 18) {
      return;
    }
    if (Math.abs(dx) > 8) {
      suppressClickRef.current = true;
    }
    const clamped = Math.max(-140, Math.min(140, dx));
    if (stageRef.current) {
      stageRef.current.style.transition = 'none';
      stageRef.current.style.transform = `translate3d(${clamped}px, 0, 0)`;
    }
  };

  const finishDrag = (clientX: number, pointerId: number, el?: HTMLElement | null) => {
    const start = dragStartRef.current;
    if (!start || start.pointerId !== pointerId) return;
    const dx = clientX - start.x;
    dragStartRef.current = null;
    setIsDragging(false);
    if (stageRef.current) {
      stageRef.current.style.transition = '';
      stageRef.current.style.transform = '';
    }
    window.setTimeout(() => {
      suppressClickRef.current = false;
    }, 0);
    if (el) {
      try {
        if (el.hasPointerCapture(pointerId)) {
          el.releasePointerCapture(pointerId);
        }
      } catch {
        // Ignore release errors.
      }
    }
    if (Math.abs(dx) >= SWIPE_THRESHOLD_PX) {
      stepSlide(dx < 0 ? 1 : -1);
    }
  };

  const handleWheel = (e: ReactWheelEvent<HTMLElement>) => {
    if (totalCount <= 1) return;
    if (Math.abs(e.deltaX) > 32 && Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.4) {
      const now = performance.now();
      if (now < wheelLockUntilRef.current) return;
      wheelLockUntilRef.current = now + 520;
      stepSlide(e.deltaX > 0 ? 1 : -1);
    }
  };

  return (
    <section
      ref={rootRef}
      className={`hero-carousel-host ${className} ${isDragging ? 'is-dragging' : ''} ${isHovered ? 'is-hovered' : ''} ${showDesktopArrows ? 'has-desktop-arrows' : ''}`.trim()}
      aria-label={ariaLabel}
      tabIndex={0}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onWheel={handleWheel}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          stepSlide(-1);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          stepSlide(1);
        }
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishDrag(e.clientX, e.pointerId, e.currentTarget)}
      onPointerCancel={(e) => finishDrag(e.clientX, e.pointerId, e.currentTarget)}
      onClickCapture={(e) => {
        if (suppressClickRef.current) {
          suppressClickRef.current = false;
          e.preventDefault();
          e.stopPropagation();
        }
      }}
    >
      <div
        ref={stageRef}
        key={`slide-${wrappedIndex}-${currentMediaItem?.id ?? 'custom'}`}
        className={`hero-slide-stage ${direction > 0 ? 'slide-next' : 'slide-prev'}`}
      >
        {isBuilderMode
          ? props.itemBuilder(wrappedIndex)
          : currentMediaItem
            ? <FeaturedMediaSlide current={currentMediaItem} />
            : null}
      </div>

      {totalCount > 1 && (
        <div
          className={`hero-progress-dots ${dotsPlacement === 'compact' ? 'is-compact' : 'is-hero'}`}
          role="tablist"
          aria-label="Slide progress indicators"
        >
          {Array.from({ length: dotCount }, (_, idx) => {
            const active = idx === wrappedIndex;
            return (
              <button
                key={idx}
                type="button"
                role="tab"
                aria-selected={active}
                aria-label={`Slide ${idx + 1}`}
                className={`hero-progress-dot ${active ? 'is-active' : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  jumpToSlide(idx);
                }}
              >
                {active && (
                  <span
                    ref={activeFillRef}
                    className="hero-progress-fill"
                    style={{ transform: `scaleX(${currentProgressRatio})` }}
                  />
                )}
              </button>
            );
          })}
        </div>
      )}

      {showDesktopArrows && (
        <>
          <button
            type="button"
            className="hero-nav-btn left"
            aria-label="Previous slide"
            onClick={(e) => {
              e.stopPropagation();
              stepSlide(-1);
            }}
          >
            <svg className="hero-nav-arrow" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="15,18 9,12 15,6" />
            </svg>
          </button>
          <button
            type="button"
            className="hero-nav-btn right"
            aria-label="Next slide"
            onClick={(e) => {
              e.stopPropagation();
              stepSlide(1);
            }}
          >
            <svg className="hero-nav-arrow" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="9,18 15,12 9,6" />
            </svg>
          </button>
        </>
      )}
    </section>
  );
}
