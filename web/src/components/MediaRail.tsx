import { useRef } from 'react';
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

export function MediaRail({
  title,
  subtitle,
  accentColor = 'var(--accent-red)',
  items,
  seeAllTo,
  loading,
  showRanks,
  upcomingRegion,
  rightSlot
}: Props) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  if (!loading && items.length === 0) return null;

  const scrollByPage = (dir: -1 | 1) => {
    const el = scrollRef.current;
    if (!el) return;
    const step = Math.max(260, Math.round(el.clientWidth * 0.78));
    el.scrollBy({ left: dir * step, behavior: 'smooth' });
  };

  return (
    <section className="rail-section">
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
          {seeAllTo && (
            <Link to={seeAllTo} className="see-all-link">
              See All &gt;
            </Link>
          )}
        </div>
      </div>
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
          : items.map((item, idx) => (
              <MediaCard
                key={`${item.mediaType}-${item.tmdbId || item.id}`}
                item={item}
                rankIndex={showRanks && idx < 10 ? idx : undefined}
                upcomingDateLabel={upcomingRegion ? formatShortDate(item.releaseDate, upcomingRegion) : undefined}
              />
            ))}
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
    </section>
  );
}
