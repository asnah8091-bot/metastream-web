import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { MediaItem } from '@metaserch/shared';
import { MediaCard } from './MediaCard';

interface Props {
  title: string;
  subtitle?: string;
  accentColor?: string;
  items: MediaItem[];
  seeAllTo?: string;
  loading?: boolean;
  showRanks?: boolean;
  upcomingRegion?: string;
  rightSlot?: React.ReactNode;
  filterBarSlot?: React.ReactNode;
  subHeader?: boolean;
  emptyMessage?: string;
}

function formatShortDate(raw?: string, region?: string): string | undefined {
  if (!raw) return undefined;
  const ms = Date.parse(`${raw.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(ms)) return undefined;
  const fmt = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC'
  }).format(new Date(ms));
  return region ? `${fmt} (${region})` : fmt;
}

export function SeeAllLink({ to, className = '' }: { to: string; className?: string }) {
  return (
    <Link to={to} className={`see-all-link ${className}`.trim()}>
      <span>See All</span>
      <svg
        className="see-all-arrow"
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <line x1="5" y1="12" x2="19" y2="12" />
        <polyline points="12 5 19 12 12 19" />
      </svg>
    </Link>
  );
}

export function MediaRail({
  title,
  subtitle,
  accentColor = 'var(--accent-red)',
  items,
  seeAllTo,
  loading,
  showRanks,
  upcomingRegion,
  rightSlot,
  filterBarSlot,
  subHeader = false,
  emptyMessage
}: Props) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [atEnd, setAtEnd] = useState(false);

  useEffect(() => {
    const el = scrollRef.current;
    const section = sectionRef.current;
    if (!el || !section || !seeAllTo || items.length === 0) {
      section?.style.setProperty('--end-p', '0');
      setAtEnd(false);
      return;
    }

    let rafId = 0;
    const updateProgress = () => {
      rafId = 0;
      const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
      const remaining = Math.max(0, maxScroll - el.scrollLeft);
      const rampPx = 210;
      const p = maxScroll <= 24 ? 0 : Math.max(0, Math.min(1, 1 - remaining / rampPx));
      section.style.setProperty('--end-p', p.toFixed(3));
      const nextAtEnd = p > 0.65;
      setAtEnd((prev) => (prev === nextAtEnd ? prev : nextAtEnd));
    };

    const onScroll = () => {
      if (!rafId) rafId = window.requestAnimationFrame(updateProgress);
    };

    updateProgress();
    el.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      el.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [seeAllTo, items.length]);

  if (!loading && items.length === 0 && !emptyMessage && !filterBarSlot) return null;

  const scrollByPage = (dir: -1 | 1) => {
    const el = scrollRef.current;
    if (!el) return;
    const step = Math.max(260, Math.round(el.clientWidth * 0.78));
    el.scrollBy({ left: dir * step, behavior: 'smooth' });
  };

  return (
    <section
      ref={sectionRef}
      className={`${subHeader ? 'rail-sub-section' : 'rail-section'} ${seeAllTo ? 'has-end-see-more' : ''} ${atEnd ? 'is-at-end' : ''}`.trim()}
    >
      {subHeader ? (
        <div className="rail-sub-header">
          <h3 className="rail-sub-title">{title}</h3>
          {seeAllTo && <SeeAllLink to={seeAllTo} className="rail-top-see-all" />}
        </div>
      ) : (
        <div className="rail-header" style={{ flexWrap: 'wrap' }}>
          <div className="rail-title-block">
            <span className="section-accent-bar" style={{ background: accentColor }} />
            <div>
              <h2 className="rail-title">{title}</h2>
              {subtitle && <div className="rail-subtitle">{subtitle}</div>}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {rightSlot}
            {seeAllTo && <SeeAllLink to={seeAllTo} className="rail-top-see-all" />}
          </div>
        </div>
      )}
      {filterBarSlot}
      {!loading && items.length === 0 && emptyMessage ? (
        <div className="surface-card explorer-empty">{emptyMessage}</div>
      ) : (
      <div className="rail-carousel-wrap">
        <button
          type="button"
          className="rail-arrow-btn left"
          aria-label={`Scroll ${title} left`}
          onClick={() => scrollByPage(-1)}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
            <polyline points="15,18 9,12 15,6" />
          </svg>
        </button>
        <div ref={scrollRef} className={`rail-scroll ${showRanks ? 'rail-ranked' : ''}`.trim()}>
        {loading && items.length === 0
          ? Array.from({ length: 6 }).map((_, idx) => (
              <div key={idx} className="media-card">
                <div className="media-poster-wrap skeleton-pulse" />
                <div className="media-card-body">
                  <div className="skeleton-pulse" style={{ height: 13, width: '80%', borderRadius: 4 }} />
                  <div className="skeleton-pulse" style={{ height: 10, width: '48%', borderRadius: 4, marginTop: 6 }} />
                </div>
              </div>
            ))
          : (
            <>
              {items.map((item, idx) => (
                <MediaCard
                  key={`${item.mediaType}-${item.tmdbId || item.id}`}
                  item={item}
                  rankIndex={showRanks && idx < 10 ? idx : undefined}
                  upcomingDateLabel={upcomingRegion ? formatShortDate(item.releaseDate, upcomingRegion) : undefined}
                />
              ))}
              {seeAllTo && items.length > 0 && (
                <Link to={seeAllTo} className="rail-see-more-card" aria-label={`See more ${title}`}>
                  <span className="rail-see-more-circle" aria-hidden="true">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="5" y1="12" x2="19" y2="12" />
                      <polyline points="12 5 19 12 12 19" />
                    </svg>
                  </span>
                  <span className="rail-see-more-title">See More</span>
                  <span className="rail-see-more-sub">{title}</span>
                </Link>
              )}
            </>
          )}
        </div>
        <button
          type="button"
          className="rail-arrow-btn right"
          aria-label={`Scroll ${title} right`}
          onClick={() => scrollByPage(1)}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
            <polyline points="9,18 15,12 9,6" />
          </svg>
        </button>
      </div>
      )}
    </section>
  );
}
