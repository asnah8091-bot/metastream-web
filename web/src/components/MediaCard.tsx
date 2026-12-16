import { Link } from 'react-router-dom';
import { getQualityBadge, type MediaItem } from '@metaserch/shared';

interface Props {
  item: MediaItem;
  subtitleOverride?: string;
  progressPercent?: number;
  rankIndex?: number;
  upcomingDateLabel?: string;
}

export function MediaCard({ item, subtitleOverride, progressPercent, rankIndex, upcomingDateLabel }: Props) {
  const isAniListOnly = item.tmdbId <= 0 && Boolean(item.aniListId);
  const targetId = item.tmdbId > 0 ? item.tmdbId : (item.aniListId || item.id);
  const typePath = isAniListOnly ? 'anilist' : String(item.mediaType).toLowerCase();
  const detailPath = `/detail/${typePath}/${targetId}`;
  const qualityBadge = getQualityBadge(item);
  const year = item.releaseDate ? item.releaseDate.slice(0, 4) : '';
  const ratingText = item.voteAverage >= 0.1 ? item.voteAverage.toFixed(1) : '';
  const todayIso = new Date().toISOString().slice(0, 10);
  const isFuture = item.releaseDate ? item.releaseDate > todayIso : false;
  const isRecentlyAdded = Boolean(
    item.releaseDate &&
    !isFuture &&
    (Date.now() - Date.parse(`${item.releaseDate.slice(0, 10)}T00:00:00Z`)) / 86_400_000 <= 14
  );

  const card = (
    <Link to={detailPath} state={{ mediaItem: item }} className="media-card">
      <div className="media-poster-wrap">
        {item.posterUrl ? (
          <img src={item.posterUrl} alt={item.title} referrerPolicy="no-referrer" loading="lazy" decoding="async" />
        ) : (
          <div style={{ width: '100%', height: '100%', display: 'grid', placeItems: 'center', color: 'var(--text-muted)', padding: 12, fontSize: '0.8rem' }}>
            {item.title}
          </div>
        )}
        <div className="badge-row">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {upcomingDateLabel || isFuture ? (
              <span className="badge badge-upcoming">UPCOMING</span>
            ) : qualityBadge === '4K UHD' ? (
              <span className="badge badge-4k">4K UHD</span>
            ) : qualityBadge === 'CAM' ? (
              <span className="badge badge-cam">CAM</span>
            ) : isRecentlyAdded ? (
              <span className="badge" style={{ background: 'rgba(10, 14, 24, 0.88)', color: 'var(--accent-red)', border: '1px solid rgba(255, 31, 46, 0.65)', whiteSpace: 'nowrap', fontSize: '0.53rem', padding: '2px 5px' }}>RECENTLY ADDED</span>
            ) : item.isOngoing ? (
              <span className="badge badge-ongoing">ONGOING</span>
            ) : null}
          </div>
          {ratingText && (
            <span className="badge badge-rating">
              <svg width="10" height="10" viewBox="0 0 24 24" fill="#FFC83D">
                <polygon points="12,2 15,9 22,9.5 16.5,14 18.2,21 12,17.2 5.8,21 7.5,14 2,9.5 9,9" />
              </svg>
              {ratingText}
            </span>
          )}
        </div>
        {typeof progressPercent === 'number' && progressPercent > 0 && (
          <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 3, background: 'rgba(0,0,0,0.6)' }}>
            <div style={{ width: `${Math.min(100, progressPercent)}%`, height: '100%', background: 'var(--accent-red)' }} />
          </div>
        )}
      </div>
      <div className="media-card-body">
        <div className="media-title">{item.title}</div>
        <div className="media-sub">
          {upcomingDateLabel || subtitleOverride || [year, String(item.mediaType).toUpperCase() === 'TV' ? 'TV' : String(item.mediaType).toUpperCase() === 'ANIME' ? 'Anime' : 'Movie'].filter(Boolean).join(' • ')}
        </div>
      </div>
    </Link>
  );

  if (typeof rankIndex === 'number') {
    return (
      <div className="ranked-card-row">
        <span className="rail-rank-number" aria-label={`Rank ${rankIndex + 1}`}>
          {rankIndex + 1}
        </span>
        {card}
      </div>
    );
  }

  return card;
}
