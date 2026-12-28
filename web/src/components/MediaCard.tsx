import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  getQualityBadge,
  isOngoingSeriesItem,
  isRecentlyAddedItem,
  isUpcomingMedia,
  type MediaItem
} from '@metaserch/shared';
import { getCachedBadge, requestAnimeBadge, type BadgeEntry } from '../services/availabilityBadgeCache';

interface Props {
  item: MediaItem;
  subtitleOverride?: string;
  progressPercent?: number;
  rankIndex?: number;
  upcomingDateLabel?: string;
}

export function MediaCard({ item, subtitleOverride, progressPercent, rankIndex, upcomingDateLabel }: Props) {
  const [imgStatus, setImgStatus] = useState<'loading' | 'loaded' | 'error'>(item.posterUrl ? 'loading' : 'error');
  const aniListBadgeId = (String(item.mediaType).toUpperCase() === 'ANIME' || (item.tmdbId <= 0 && Boolean(item.aniListId)))
    ? Number(item.aniListId || 0)
    : 0;
  const [availBadge, setAvailBadge] = useState<BadgeEntry | null>(() =>
    aniListBadgeId > 0 ? getCachedBadge(aniListBadgeId) : null
  );

  useEffect(() => {
    setImgStatus(item.posterUrl ? 'loading' : 'error');
  }, [item.posterUrl]);

  const isUpcoming = Boolean(upcomingDateLabel) || isUpcomingMedia(item);
  useEffect(() => {
    if (isUpcoming || aniListBadgeId <= 0) {
      setAvailBadge(null);
      return;
    }
    return requestAnimeBadge(aniListBadgeId, (entry) => setAvailBadge(entry));
  }, [aniListBadgeId, isUpcoming]);

  const isAniListOnly = item.tmdbId <= 0 && Boolean(item.aniListId);
  const targetId = item.tmdbId > 0 ? item.tmdbId : (item.aniListId || item.id);
  const typePath = isAniListOnly ? 'anilist' : String(item.mediaType).toLowerCase();
  const detailPath = `/detail/${typePath}/${targetId}`;
  const isOngoing = !isUpcoming && isOngoingSeriesItem(item);
  const isRecentlyAdded = !isUpcoming && isRecentlyAddedItem(item);
  const isNoStreamConfirmed = !isUpcoming && availBadge?.status === 'NO_STREAM_CONFIRMED';
  const qualityBadge = !isUpcoming ? getQualityBadge(item) : '';
  const year = item.releaseDate ? item.releaseDate.slice(0, 4) : '';
  const ratingText = item.voteAverage >= 0.1 ? item.voteAverage.toFixed(1) : '';

  const card = (
    <Link to={detailPath} state={{ mediaItem: item }} className="media-card">
      <div className={`media-poster-wrap ${imgStatus === 'loading' ? 'skeleton-pulse' : ''}`}>
        {item.posterUrl && imgStatus !== 'error' ? (
          <img
            src={item.posterUrl}
            alt={item.title}
            referrerPolicy="no-referrer"
            loading="lazy"
            decoding="async"
            onLoad={() => setImgStatus('loaded')}
            onError={() => setImgStatus('error')}
            style={{
              opacity: imgStatus === 'loaded' ? 1 : 0,
              transition: 'opacity 180ms ease'
            }}
          />
        ) : (
          <div className="media-poster-fallback">
            <span>{item.title}</span>
          </div>
        )}
        <div className="badge-row">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {isUpcoming ? (
              <span className="badge badge-upcoming">UPCOMING</span>
            ) : isNoStreamConfirmed ? (
              <span className="badge badge-cam">NO STREAM</span>
            ) : isOngoing ? (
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
        {(qualityBadge || isRecentlyAdded) && (
          <div
            className="badge-bottom-row"
            style={typeof progressPercent === 'number' && progressPercent > 0 ? { bottom: 8 } : undefined}
          >
            {qualityBadge ? (
              <span className={`badge ${qualityBadge === '4K UHD' ? 'badge-4k' : 'badge-cam'}`}>{qualityBadge}</span>
            ) : (
              <span />
            )}
            {isRecentlyAdded && (
              <span className="badge badge-recent">RECENTLY ADDED</span>
            )}
          </div>
        )}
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
