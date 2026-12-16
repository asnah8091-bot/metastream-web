import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { MediaItem } from '@metaserch/shared';

interface Props {
  items: MediaItem[];
  loading?: boolean;
}

export function HeroCarousel({ items, loading }: Props) {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (items.length <= 1) return;
    const id = window.setInterval(() => {
      setIndex((prev) => (prev + 1) % items.length);
    }, 6500);
    return () => window.clearInterval(id);
  }, [items.length]);

  if (loading && items.length === 0) {
    return <div className="hero-billboard skeleton-pulse" />;
  }

  const current = items[index % Math.max(1, items.length)];
  if (!current) return null;

  const isAniListOnly = current.tmdbId <= 0 && Boolean(current.aniListId);
  const targetId = current.tmdbId > 0 ? current.tmdbId : (current.aniListId || current.id);
  const typePath = isAniListOnly ? 'anilist' : String(current.mediaType).toLowerCase();

  return (
    <section className="hero-billboard" aria-label="Featured media carousel">
      <img className="hero-bg" src={current.backdropUrl || current.posterUrl} alt={current.title} />
      <div className="hero-billboard-gradient">
        <div className="hero-content-inner">
          <div className="hero-text-stack">
          {current.logoUrl ? (
            <img
              src={current.logoUrl}
              alt={current.title}
              style={{ maxWidth: 290, maxHeight: 82, objectFit: 'contain', objectPosition: 'left bottom', alignSelf: 'flex-start' }}
            />
          ) : (
            <h1 style={{ margin: 0, fontSize: 'clamp(1.65rem, 3.6vw, 2.55rem)', fontWeight: 900, lineHeight: 1.05, textShadow: '0 2px 10px rgba(0,0,0,0.85)' }}>
              {current.title}
            </h1>
          )}

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            {current.isOngoing && <span className="badge badge-upcoming" style={{ borderColor: '#2FD58A', color: '#2FD58A' }}>ONGOING</span>}
            {current.voteAverage >= 0.1 && (
              <span style={{ fontSize: '0.84rem', fontWeight: 700, color: '#EEF3FB' }}>
                {current.voteAverage.toFixed(1)} Rating
              </span>
            )}
            <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
              {current.releaseDate ? current.releaseDate.slice(0, 4) : ''} • {String(current.mediaType).toUpperCase()}
            </span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, maxWidth: 440, marginTop: 2 }}>
            <Link
              to={`/watch/${typePath}/${targetId}`}
              state={{ mediaItem: current }}
              className="pill-btn primary"
              style={{ padding: '11px 16px', fontSize: '0.92rem' }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                <polygon points="6,4 20,12 6,20" />
              </svg>
              Watch Now
            </Link>
            <Link
              to={`/detail/${typePath}/${targetId}`}
              state={{ mediaItem: current }}
              className="pill-btn glass"
              style={{ padding: '11px 16px', fontSize: '0.92rem' }}
            >
              Details
            </Link>
          </div>

          {items.length > 1 && (
            <div style={{ display: 'flex', justifyContent: 'center', gap: 6, marginTop: 6 }}>
              {items.slice(0, 8).map((item, idx) => {
                const active = idx === index % items.length;
                return (
                  <button
                    key={item.id}
                    aria-label={`Slide ${idx + 1}`}
                    onClick={() => setIndex(idx)}
                    style={{
                      width: active ? 20 : 6,
                      height: 6,
                      borderRadius: 999,
                      background: active ? 'var(--accent-red)' : 'rgba(238,243,251,0.35)',
                      transition: 'all 0.2s'
                    }}
                  />
                );
              })}
            </div>
          )}
          </div>
        </div>
      </div>
    </section>
  );
}
