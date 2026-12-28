import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  formatReleaseDisplayDate,
  getQualityBadge,
  isOngoingSeriesItem,
  isRecentlyAddedItem,
  isUpcomingMedia,
  type EpisodeItem,
  type MediaDetails,
  type MediaItem,
  type TorrentCategory,
  type TorrentItem
} from '@metaserch/shared';
import { GlassPopoverSelect } from '../components/GlassPopoverSelect';
import { MediaRail } from '../components/MediaRail';
import { ProgressiveBlur } from '../components/ProgressiveBlur';
import { apiClient } from '../services/apiClient';
import { requestEpisodeNotificationPermission } from '../services/installAndNotify';
import {
  addItemToPlaylist,
  isFavoriteItem,
  isInWatchLater,
  toggleFavoriteItem,
  toggleReminder,
  toggleWatchLaterItem,
  useAppStore
} from '../state/store';

type DetailTab = 'EPISODES' | 'TORRENTS' | 'DETAILS';

function formatPos(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function MediaDetailPage() {
  const { type = 'movie', id = '0' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const store = useAppStore();
  const stateItem = (location.state as { mediaItem?: MediaItem } | null)?.mediaItem;

  const numericId = Number(id) || 0;
  const isAniListRoute = type.toLowerCase() === 'anilist' || Boolean(stateItem && stateItem.tmdbId <= 0 && stateItem.aniListId);
  const [details, setDetails] = useState<MediaDetails | null>(null);
  const [selectedSeason, setSelectedSeason] = useState(1);
  const [selectedTorrentEp, setSelectedTorrentEp] = useState(1);
  const [torrentPackMode, setTorrentPackMode] = useState(false);
  const [seasonsExpanded, setSeasonsExpanded] = useState(false);
  const [episodes, setEpisodes] = useState<EpisodeItem[]>([]);
  const [availability, setAvailability] = useState<{
    status: 'PLAYABLE' | 'UNRELEASED' | 'NO_STREAM_CONFIRMED' | 'UNKNOWN';
    hasSub: boolean | null;
    hasDub: boolean | null;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [playlistModalOpen, setPlaylistModalOpen] = useState(false);

  const isSeriesGuess = isAniListRoute || String(stateItem?.mediaType ?? type).toUpperCase() !== 'MOVIE';
  const [tab, setTab] = useState<DetailTab>(isSeriesGuess ? 'EPISODES' : 'DETAILS');
  const [torrents, setTorrents] = useState<TorrentItem[]>([]);
  const [torrentsVisibleCount, setTorrentsVisibleCount] = useState(20);
  const [torrentsLoading, setTorrentsLoading] = useState(false);
  const [torrentsLoaded, setTorrentsLoaded] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [topbarScrolled, setTopbarScrolled] = useState(false);

  const goBack = () => {
    if (location.key !== 'default') {
      navigate(-1);
    } else {
      navigate('/');
    }
  };

  useEffect(() => {
    const onScroll = () => setTopbarScrolled(window.scrollY > 40);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setTorrents([]);
    setTorrentsVisibleCount(20);
    setTorrentsLoaded(false);
    const detailType = isAniListRoute ? 'ANILIST' : type.toUpperCase();
    apiClient
      .getMediaDetail(detailType, numericId, controller.signal)
      .then((res) => {
        setDetails(res);
        const aniMatch = isAniListRoute
          ? res.seasons.find((s) => s.aniListId === numericId)
          : undefined;
        const firstRealSeason = aniMatch ?? res.seasons.find((s) => s.seasonNumber >= 1) ?? res.seasons[0];
        setSelectedSeason(firstRealSeason?.seasonNumber ?? 1);
        if (firstRealSeason?.episodes && firstRealSeason.episodes.length > 0) {
          setEpisodes(firstRealSeason.episodes);
        }
        const seriesFlag = String(res.mediaType).toUpperCase() !== 'MOVIE';
        setTab(seriesFlag ? 'EPISODES' : 'DETAILS');
        setLoading(false);
      })
      .catch(() => setLoading(false));
    return () => controller.abort();
  }, [type, numericId, isAniListRoute]);

  const activeItem: MediaItem | undefined = details ?? stateItem;
  const isSeries = isAniListRoute || String(activeItem?.mediaType ?? type).toUpperCase() !== 'MOVIE';

  useEffect(() => {
    if (!isSeries || numericId <= 0 || !details) return;
    const seasonObj = details.seasons.find((s) => s.seasonNumber === selectedSeason);
    if (seasonObj?.episodes && seasonObj.episodes.length > 0) {
      setEpisodes(seasonObj.episodes);
      return;
    }
    const controller = new AbortController();
    const isAnimeEntry = Boolean(seasonObj?.entryFormat && seasonObj.entryFormat !== 'TMDB');
    const request = isAnimeEntry
      ? apiClient.getAnimeEntryEpisodes(
          {
            aniListId: details.aniListId || (isAniListRoute ? numericId : undefined),
            entryAniListId: seasonObj?.aniListId,
            seasonNumber: selectedSeason,
            tmdbId: details.tmdbId > 0 ? details.tmdbId : (!isAniListRoute ? numericId : 0),
            title: details.title,
            releaseDate: details.releaseDate
          },
          controller.signal
        )
      : isAniListRoute
        ? Promise.resolve({ episodes: seasonObj?.episodes ?? [] })
        : apiClient.getSeasonEpisodes(numericId, selectedSeason, controller.signal);

    request
      .then((res) => setEpisodes(res.episodes))
      .catch(() => setEpisodes([]));
    return () => controller.abort();
  }, [isSeries, isAniListRoute, numericId, selectedSeason, details]);

  const seasons = (details?.seasons ?? []).filter((s) => s.seasonNumber >= 1);
  const activeSeasonMeta = seasons.find((s) => s.seasonNumber === selectedSeason);

  useEffect(() => {
    if (!activeItem || (!isAniListRoute && !(activeItem.aniListId && activeItem.aniListId > 0))) {
      setAvailability(null);
      return;
    }
    const entryAniListId = (activeSeasonMeta?.aniListId ?? 0) > 0
      ? Number(activeSeasonMeta?.aniListId)
      : (activeItem.aniListId || (isAniListRoute ? numericId : 0));
    if (entryAniListId <= 0) {
      setAvailability(null);
      return;
    }
    const controller = new AbortController();
    const hasTmdbMatch = Boolean(activeItem.tmdbId > 0 && (activeSeasonMeta?.tmdbSeasonNumber ?? 0) > 0);
    const hasAniZipData = episodes.some((e) => e.name && !/^Episode\s+\d+$/i.test(e.name));
    apiClient
      .getAnimeAvailability(
        {
          aniListId: entryAniListId,
          malId: activeSeasonMeta?.malId || 0,
          episode: selectedTorrentEp || 1,
          isUpcoming: Boolean(activeSeasonMeta?.isUpcoming),
          hasTmdbMatch,
          hasAniZipData
        },
        controller.signal
      )
      .then((res) => setAvailability(res))
      .catch(() => setAvailability(null));
    return () => controller.abort();
  }, [activeItem, activeSeasonMeta, isAniListRoute, numericId, episodes, selectedTorrentEp]);

  useEffect(() => {
    if (tab !== 'TORRENTS' || torrentsLoaded || !activeItem?.title) return;
    const controller = new AbortController();
    setTorrentsLoading(true);
    const fmt = (activeSeasonMeta?.entryFormat ?? '').toUpperCase();
    const isMovieEntry = fmt === 'MOVIE';
    const isSpecialEntry = fmt === 'OVA' || fmt === 'SPECIAL';
    const sTag = `S${String(activeSeasonMeta?.tvSeasonNumber || selectedSeason).padStart(2, '0')}`;
    const eTag = `E${String(selectedTorrentEp).padStart(2, '0')}`;
    const torrentQuery = isSeries && activeSeasonMeta
      ? isMovieEntry || isSpecialEntry
        ? (activeSeasonMeta.entryTitle || activeItem.title)
        : torrentPackMode
          ? `${activeItem.title} ${sTag}`
          : `${activeItem.title} ${sTag}${eTag}`
      : activeItem.title;
    const cat: TorrentCategory = String(activeItem.mediaType).toUpperCase() === 'ANIME'
      ? isMovieEntry ? 'ALL' : 'ANIME'
      : String(activeItem.mediaType).toUpperCase() === 'TV'
        ? 'TV'
        : 'MOVIE';
    apiClient
      .searchTorrents(torrentQuery, cat, controller.signal)
      .then((res) => {
        setTorrents(res.items);
        setTorrentsLoaded(true);
        setTorrentsLoading(false);
      })
      .catch(() => {
        setTorrentsLoading(false);
      });
    return () => controller.abort();
  }, [tab, torrentsLoaded, activeItem?.title, activeItem?.mediaType, isSeries, selectedSeason, selectedTorrentEp, torrentPackMode, activeSeasonMeta]);

  const historyMatches = store.watchHistory.filter((h) =>
    isAniListRoute ? (h.aniListId === numericId || h.mediaId === numericId) : h.tmdbId === numericId
  );
  const resumeEntry = historyMatches[0];
  const hasResumeProgress = Boolean(resumeEntry && resumeEntry.positionMs >= 5000);
  const inWatchLater = activeItem ? isInWatchLater(activeItem) : false;
  const isFav = activeItem ? isFavoriteItem(activeItem) : false;
  const reminderId = `rem_${isAniListRoute ? 'ani' : 'tmdb'}_${numericId}`;
  const hasReminder = store.reminders.some((r) => r.id === reminderId);

  if (loading && !activeItem) {
    return (
      <main>
        <div className="detail-fixed-topbar">
          <div className="detail-fixed-topbar-inner">
            <button className="circle-icon-btn detail-action-circle" onClick={goBack} aria-label="Back">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                <polyline points="15,18 9,12 15,6" />
              </svg>
            </button>
          </div>
        </div>
        <div className="detail-hero skeleton-pulse" />
      </main>
    );
  }

  if (!activeItem) {
    return (
      <main className="page-container">
        <button className="pill-btn" onClick={goBack}>Back</button>
        <p style={{ color: 'var(--text-muted)', marginTop: 18 }}>Media details could not be loaded.</p>
      </main>
    );
  }

  const isUpcoming = isUpcomingMedia(activeItem);
  const isOngoing = !isUpcoming && isOngoingSeriesItem(activeItem);
  const isRecentlyAdded = !isUpcoming && isRecentlyAddedItem(activeItem);
  const upcomingDateText = isUpcoming ? formatReleaseDisplayDate(activeItem.releaseDate) : '';
  const badge = !isUpcoming ? getQualityBadge(activeItem) : '';
  const playSeason = resumeEntry?.seasonNumber || selectedSeason || 1;
  const playEpisode = resumeEntry?.episodeNumber || 1;
  const playSeasonMeta = seasons.find((s) => s.seasonNumber === playSeason) ?? activeSeasonMeta;
  const playBadgeLabel = (() => {
    if (!playSeasonMeta) return `S${playSeason}:E${playEpisode}`;
    const short = playSeasonMeta.shortLabel || `Season ${playSeason}`;
    if (playSeasonMeta.entryFormat === 'MOVIE' && (playSeasonMeta.episodeCount ?? 1) <= 1) {
      return short.replace(/^Movie:\s*/i, '').trim() || short;
    }
    const compact = short.startsWith('Season ') ? `S${short.slice(7).trim()}` : `S${playSeasonMeta.tvSeasonNumber || playSeason}`;
    return `${compact}:E${playEpisode}`;
  })();
  const watchType = isAniListRoute ? 'anilist' : String(activeItem.mediaType).toLowerCase();
  const watchPath = `/watch/${watchType}/${numericId}?season=${playSeason}&episode=${playEpisode}`;
  const movieEntryCount = seasons.filter((s) => s.entryFormat === 'MOVIE').length;
  const specialEntryCount = seasons.filter((s) => s.entryFormat === 'OVA' || s.entryFormat === 'SPECIAL').length;
  const tvSeasonCount = Math.max(seasons.length > 0 ? 0 : 1, seasons.length - movieEntryCount - specialEntryCount);
  const seriesCountsLabel = [
    tvSeasonCount > 0 ? `${tvSeasonCount} Season${tvSeasonCount > 1 ? 's' : ''}` : '',
    movieEntryCount > 0 ? `${movieEntryCount} Movie${movieEntryCount > 1 ? 's' : ''}` : '',
    specialEntryCount > 0 ? `${specialEntryCount} Special${specialEntryCount > 1 ? 's' : ''}` : ''
  ].filter(Boolean).join(', ') || '1 Season';
  const curSeasonTitle = activeSeasonMeta?.shortLabel || `Season ${selectedSeason}`;
  const curYear = activeSeasonMeta?.airDate?.slice(0, 4);
  const curEpCount = episodes.length || activeSeasonMeta?.episodeCount || 0;
  const curSubtitle = activeSeasonMeta?.entryFormat === 'MOVIE'
    ? `${activeSeasonMeta.isUpcoming ? 'Upcoming movie' : 'Feature Movie'}${curYear ? ` • ${curYear}` : ''}`
    : `${curEpCount} ${curEpCount === 1 ? 'episode' : 'episodes'}${curYear ? ` • ${curYear}` : ''}`;

  return (
    <main>
      <div className={`detail-fixed-topbar ${topbarScrolled ? 'is-scrolled' : ''}`}>
        <div className="detail-fixed-topbar-inner">
          <button className="circle-icon-btn detail-action-circle" onClick={goBack} aria-label="Back">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
              <polyline points="15,18 9,12 15,6" />
            </svg>
          </button>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              className="circle-icon-btn detail-action-circle"
              style={inWatchLater ? { borderColor: 'var(--accent-cyan)', color: 'var(--accent-cyan)' } : undefined}
              onClick={() => toggleWatchLaterItem(activeItem)}
              aria-label={inWatchLater ? 'Saved in Watch Later' : 'Watch Later'}
              title={inWatchLater ? 'Saved in Watch Later' : 'Watch Later'}
            >
              <svg width="17" height="17" viewBox="0 0 24 24" fill={inWatchLater ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2">
                <path d="M6 4h12v16l-6-4-6 4V4z" />
              </svg>
            </button>
            <button
              className="circle-icon-btn detail-action-circle"
              style={isFav ? { borderColor: 'var(--accent-red)', color: 'var(--accent-red)' } : undefined}
              onClick={() => toggleFavoriteItem(activeItem)}
              aria-label={isFav ? 'Remove from Favorites' : 'Add to Favorites'}
              title={isFav ? 'Favorited' : 'Favorite'}
            >
              <svg width="17" height="17" viewBox="0 0 24 24" fill={isFav ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2">
                <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
              </svg>
            </button>
            <button
              className="circle-icon-btn detail-action-circle"
              aria-label="Share link"
              title="Share"
              onClick={() => {
                const shareUrl = window.location.href;
                if (navigator.share) {
                  void navigator.share({ title: activeItem.title, url: shareUrl }).catch(() => undefined);
                } else {
                  void navigator.clipboard?.writeText(shareUrl);
                }
              }}
            >
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="18" cy="5" r="3" />
                <circle cx="6" cy="12" r="3" />
                <circle cx="18" cy="19" r="3" />
                <line x1="8.6" y1="13.5" x2="15.4" y2="17.5" />
                <line x1="15.4" y1="6.5" x2="8.6" y2="10.5" />
              </svg>
            </button>
          </div>
        </div>
      </div>

      <section className="detail-hero">
        <div className="detail-bg-frame">
          <ProgressiveBlur startFraction={0.5} maxSigma={25} layers={7}>
            <img className="detail-bg" src={activeItem.backdropUrl || activeItem.posterUrl} alt={activeItem.title} />
          </ProgressiveBlur>
        </div>
        <div className="detail-hero-gradient">

          <div style={{ textAlign: 'center', maxWidth: 680, width: '100%', margin: '0 auto', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
            <h1 style={{ margin: 0, fontSize: 'clamp(1.7rem, 4vw, 2.6rem)', fontWeight: 900, textShadow: '0 2px 12px rgba(0,0,0,0.85)' }}>
              {activeItem.title}
            </h1>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', fontSize: '0.86rem', color: 'var(--text-muted)' }}>
              {activeItem.voteAverage >= 0.1 && (
                <span className="badge badge-rating" style={{ fontSize: '0.78rem', padding: '3px 9px' }}>
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="#FFC83D">
                    <polygon points="12,2 15,9 22,9.5 16.5,14 18.2,21 12,17.2 5.8,21 7.5,14 2,9.5 9,9" />
                  </svg>
                  {activeItem.voteAverage.toFixed(1)}
                </span>
              )}
              {isUpcoming && (
                <span className="badge badge-upcoming">
                  {upcomingDateText ? `UPCOMING • ${upcomingDateText}` : 'UPCOMING'}
                </span>
              )}
              {isOngoing && <span className="badge badge-ongoing">ONGOING</span>}
              {isRecentlyAdded && <span className="badge badge-recent">RECENTLY ADDED</span>}
              {badge && <span className={`badge ${badge === 'CAM' ? 'badge-cam' : 'badge-4k'}`}>{badge}</span>}
              <span>
                {[
                  activeItem.releaseDate?.slice(0, 4),
                  isSeries ? seriesCountsLabel : details?.runtime ? `${details.runtime}m` : '',
                  activeItem.genres.slice(0, 2).join(', ')
                ].filter(Boolean).join(' • ')}
              </span>
            </div>
          </div>
        </div>
      </section>

      <div className="page-container detail-page-body detail-main-with-hero">
        <div className="detail-primary-actions">
          <Link
            to={watchPath}
            state={{ mediaItem: activeItem, details }}
            className="pill-btn primary detail-play-cta"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
              <polygon points="6,4 20,12 6,20" />
            </svg>
            {hasResumeProgress && resumeEntry
              ? isSeries
                ? `Resume ${playBadgeLabel} (${formatPos(resumeEntry.positionMs)})`
                : `Resume Playback (${formatPos(resumeEntry.positionMs)})`
              : availability?.status === 'NO_STREAM_CONFIRMED'
                ? 'No Stream Yet (Try Servers)'
                : isSeries && playEpisode > 1
                  ? `Play ${playBadgeLabel}`
                  : 'Instant Stream'}
          </Link>
          {availability?.status === 'NO_STREAM_CONFIRMED' && (
            <span className="meta-pill" style={{ borderColor: 'rgba(255,107,107,0.45)', color: '#ffb3b3' }}>
              No Stream Yet
            </span>
          )}
          {availability?.status === 'PLAYABLE' && (availability.hasSub || availability.hasDub) && (
            <span className="meta-pill">
              {availability.hasSub && availability.hasDub ? 'SUB • DUB' : availability.hasSub ? 'SUB ONLY' : 'DUB'}
            </span>
          )}

          <button className="pill-btn detail-secondary-btn" onClick={() => setPlaylistModalOpen(true)}>
            + Playlist
          </button>

          {details?.trailerUrl && (
            <a href={details.trailerUrl} target="_blank" rel="noreferrer" className="pill-btn detail-secondary-btn">
              Trailer
            </a>
          )}
        </div>

        <div className="detail-tabs" role="tablist" aria-label="Title details sections">
          {isSeries && (
            <button role="tab" aria-selected={tab === 'EPISODES'} className={`detail-tab-btn ${tab === 'EPISODES' ? 'active' : ''}`} onClick={() => setTab('EPISODES')}>
              Episodes
            </button>
          )}
          <button role="tab" aria-selected={tab === 'DETAILS'} className={`detail-tab-btn ${tab === 'DETAILS' ? 'active' : ''}`} onClick={() => setTab('DETAILS')}>
            Cast &amp; Details
          </button>
          <button role="tab" aria-selected={tab === 'TORRENTS'} className={`detail-tab-btn ${tab === 'TORRENTS' ? 'active' : ''}`} onClick={() => setTab('TORRENTS')}>
            Torrents{torrents.length > 0 ? ` (${torrents.length})` : ''}
          </button>
        </div>

        {tab === 'EPISODES' && isSeries && (
          <section>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: seasonsExpanded && seasons.length > 0 ? 10 : 14 }}>
              <button
                className={`pill-btn ${hasReminder ? 'active' : ''}`}
                style={{ minHeight: 44, padding: '8px 14px', flexShrink: 0 }}
                onClick={async () => {
                  await requestEpisodeNotificationPermission().catch(() => undefined);
                  toggleReminder({
                    id: reminderId,
                    tmdbId: isAniListRoute ? 0 : (activeItem.tmdbId || numericId),
                    aniListId: activeItem.aniListId || (isAniListRoute ? numericId : undefined),
                    showTitle: activeItem.title,
                    airDate: activeItem.nextEpisodeAirDate || activeItem.releaseDate || '',
                    season: selectedSeason,
                    episode: 1,
                    episodeName: 'Next Episode',
                    posterUrl: activeItem.posterUrl,
                    createdAt: Date.now()
                  });
                }}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill={hasReminder ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2">
                  <path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
                  <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                </svg>
                {hasReminder ? 'Notified' : 'Notify Me'}
              </button>

              <button
                type="button"
                className="season-expand-pill"
                aria-expanded={seasonsExpanded}
                aria-label="Toggle season release order list"
                onClick={() => setSeasonsExpanded((prev) => !prev)}
              >
                <span
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: 999,
                    border: `2px solid ${activeSeasonMeta?.isUpcoming ? 'var(--text-muted)' : 'var(--accent-green)'}`,
                    display: 'grid',
                    placeItems: 'center',
                    fontSize: '0.76rem',
                    fontWeight: 800,
                    flexShrink: 0
                  }}
                >
                  {episodes.length || activeSeasonMeta?.episodeCount || 0}
                </span>
                <div>
                  <div style={{ fontWeight: 800, fontSize: '0.88rem', lineHeight: 1.2 }}>
                    {curSeasonTitle}
                  </div>
                  <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: 2 }}>
                    {curSubtitle}
                  </div>
                </div>
                {seasons.length > 1 && (
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    style={{
                      marginLeft: 4,
                      transform: seasonsExpanded ? 'rotate(180deg)' : 'rotate(0deg)',
                      transition: 'transform 0.16s ease'
                    }}
                  >
                    <polyline points="6,9 12,15 18,9" />
                  </svg>
                )}
              </button>
            </div>

            {seasonsExpanded && seasons.length > 0 && (
              <div className="season-pills-bar" role="tablist" aria-label="Chronological release order">
                {seasons.map((s) => {
                  const isActive = s.seasonNumber === selectedSeason;
                  const label = s.pillLabel || (s.episodeCount > 0 ? `Season ${s.seasonNumber} (${s.episodeCount} Ep)` : `Season ${s.seasonNumber}`);
                  return (
                    <button
                      key={`${s.id}-${s.seasonNumber}`}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      className={`season-timeline-pill ${isActive ? 'active' : ''}`}
                      onClick={() => {
                        setSelectedSeason(s.seasonNumber);
                        setSelectedTorrentEp(1);
                        setTorrentsLoaded(false);
                      }}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="responsive-cards-grid">
              {episodes.map((ep) => {
                const hist = historyMatches.find((h) => h.seasonNumber === ep.seasonNumber && h.episodeNumber === ep.episodeNumber);
                const pct = hist && hist.durationMs > 0 ? Math.min(100, Math.round((hist.positionMs / hist.durationMs) * 100)) : 0;
                const completed = pct >= 90;
                const watching = pct > 0 && !completed;

                return (
                  <div
                    key={ep.id}
                    className="surface-card"
                    style={{
                      padding: 10,
                      display: 'flex',
                      gap: 10,
                      alignItems: 'center',
                      minWidth: 0,
                      width: '100%',
                      borderColor: completed ? 'rgba(47,213,138,0.55)' : watching ? 'rgba(255,31,46,0.65)' : 'var(--stroke-subtle)',
                      background: completed ? 'rgba(16, 48, 36, 0.35)' : undefined
                    }}
                  >
                    <Link
                      to={`/watch/${watchType}/${numericId}?season=${ep.seasonNumber}&episode=${ep.episodeNumber}`}
                      state={{ mediaItem: activeItem, details }}
                      style={{ display: 'block', position: 'relative', width: 'clamp(88px, 26vw, 118px)', aspectRatio: '16 / 9', borderRadius: 8, overflow: 'hidden', background: 'var(--surface-secondary)', flexShrink: 0 }}
                    >
                      {ep.stillUrl && <img src={ep.stillUrl} alt={ep.name} referrerPolicy="no-referrer" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />}
                      {ep.runtime > 0 && (
                        <span style={{ position: 'absolute', right: 4, bottom: 4, background: 'rgba(6,10,20,0.86)', fontSize: '0.68rem', padding: '1px 5px', borderRadius: 4, fontWeight: 700 }}>
                          {ep.runtime}m
                        </span>
                      )}
                    </Link>

                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, minWidth: 0 }}>
                        <Link
                          to={`/watch/${watchType}/${numericId}?season=${ep.seasonNumber}&episode=${ep.episodeNumber}`}
                          state={{ mediaItem: activeItem, details }}
                          style={{ fontWeight: 700, fontSize: '0.9rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', flex: 1, minWidth: 0 }}
                        >
                          {ep.episodeNumber}. {ep.name}
                        </Link>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                          <Link
                            to={`/watch/${watchType}/${numericId}?season=${ep.seasonNumber}&episode=${ep.episodeNumber}`}
                            state={{ mediaItem: activeItem, details }}
                            aria-label={`Play episode ${ep.episodeNumber}`}
                            style={{ width: 36, height: 36, display: 'grid', placeItems: 'center', borderRadius: 999, color: 'var(--accent-red)' }}
                          >
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
                              <polygon points="7,5 19,12 7,19" />
                            </svg>
                          </Link>
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', margin: '4px 0' }}>
                        {ep.isUpcoming ? (
                          <span className="badge badge-upcoming">UPCOMING</span>
                        ) : completed ? (
                          <span className="badge badge-ongoing">COMPLETED</span>
                        ) : watching ? (
                          <span className="badge badge-4k">WATCHING • {pct}%</span>
                        ) : (
                          <span className="badge badge-rating" style={{ color: 'var(--text-muted)' }}>NOT WATCHED</span>
                        )}
                        {ep.airDate && <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>{ep.airDate}</span>}
                      </div>
                      <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                        {ep.overview || 'Tap to stream episode.'}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {tab === 'TORRENTS' && (
          <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {isSeries && seasons.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 4 }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <GlassPopoverSelect
                    ariaLabel="Torrent Season"
                    columns={seasons.length > 6 ? 2 : 1}
                    value={String(selectedSeason)}
                    onChange={(val) => {
                      setSelectedSeason(Number(val));
                      setSelectedTorrentEp(1);
                      setTorrentsLoaded(false);
                    }}
                    options={seasons.map((s) => ({
                      value: String(s.seasonNumber),
                      label: s.shortLabel || `Season ${s.seasonNumber}`
                    }))}
                    style={{ width: '100%', justifyContent: 'space-between' }}
                  />
                  <GlassPopoverSelect
                    ariaLabel="Torrent Episode"
                    columns={Math.max(1, episodes.length || activeSeasonMeta?.episodeCount || 1) > 6 ? 2 : 1}
                    disabled={activeSeasonMeta?.entryFormat === 'MOVIE' || torrentPackMode}
                    value={String(selectedTorrentEp)}
                    onChange={(val) => {
                      setSelectedTorrentEp(Number(val));
                      setTorrentsLoaded(false);
                    }}
                    options={Array.from({ length: Math.max(1, episodes.length || activeSeasonMeta?.episodeCount || 1) }).map((_, i) => ({
                      value: String(i + 1),
                      label: activeSeasonMeta?.entryFormat === 'MOVIE' ? 'Movie Entry' : `Episode ${i + 1}`
                    }))}
                    style={{ width: '100%', justifyContent: 'space-between' }}
                  />
                </div>
                {activeSeasonMeta?.entryFormat !== 'MOVIE' && (
                  <button
                    type="button"
                    className={`pill-btn ${torrentPackMode ? 'active' : ''}`}
                    style={{ width: '100%' }}
                    onClick={() => {
                      setTorrentPackMode((prev) => !prev);
                      setTorrentsLoaded(false);
                    }}
                  >
                    Complete {curSeasonTitle} Pack
                  </button>
                )}
              </div>
            )}
            {torrentsLoading && <p style={{ color: 'var(--text-muted)' }}>Searching torrent indexers for &quot;{activeItem.title}&quot;...</p>}
            {!torrentsLoading && torrents.length === 0 && (
              <p style={{ color: 'var(--text-muted)' }}>No torrents returned for &quot;{activeItem.title}&quot;.</p>
            )}
            <div className="responsive-cards-grid">
            {torrents.slice(0, torrentsVisibleCount).map((tor) => (
              <div key={tor.id} className="surface-card" style={{ padding: 12, display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                <div style={{ flex: '1 1 260px' }}>
                  <div style={{ fontWeight: 600, marginBottom: 4 }}>{tor.title}</div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    <span className="badge badge-4k">{tor.qualityTag || 'HD'}</span>
                    <span>{tor.provider}</span>
                    <span>{tor.size}</span>
                    <span style={{ color: 'var(--accent-green)' }}>Seeds: {tor.seeders}</span>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    className="pill-btn"
                    onClick={() => {
                      navigator.clipboard?.writeText(tor.magnetUri);
                      setCopiedId(tor.id);
                      window.setTimeout(() => setCopiedId(null), 2000);
                    }}
                  >
                    {copiedId === tor.id ? 'Copied Magnet' : 'Copy Magnet'}
                  </button>
                  <a href={tor.magnetUri} className="pill-btn active">Open Magnet</a>
                </div>
              </div>
            ))}
            </div>
            {torrents.length > torrentsVisibleCount && (
              <div style={{ display: 'flex', justifyContent: 'center', marginTop: 8 }}>
                <button
                  type="button"
                  className="pill-btn"
                  style={{ minHeight: 44, padding: '8px 20px' }}
                  onClick={() => setTorrentsVisibleCount((c) => c + 20)}
                >
                  Show More Torrents ({torrents.length - torrentsVisibleCount} remaining)
                </button>
              </div>
            )}
          </section>
        )}

        {tab === 'DETAILS' && (
          <section>
            {activeItem.overview && (
              <div className="surface-card" style={{ padding: 14, marginBottom: 18 }}>
                <div style={{ fontWeight: 700, fontSize: '0.9rem', marginBottom: 6 }}>Overview</div>
                <p style={{ color: 'var(--text-muted)', lineHeight: 1.55, margin: 0, fontSize: '0.88rem' }}>
                  {activeItem.overview}
                </p>
              </div>
            )}
            {(details?.cast?.length ?? 0) > 0 && (
              <div className="rail-section" style={{ marginTop: 0 }}>
                <div className="rail-header">
                  <div className="rail-title-block">
                    <span className="section-accent-bar" />
                    <h2 className="rail-title">Cast</h2>
                  </div>
                </div>
                <div className="rail-scroll">
                  {details!.cast.map((member) => (
                    <div key={member.id} className="surface-card" style={{ padding: 10 }}>
                      <div style={{ aspectRatio: '1 / 1', borderRadius: 10, overflow: 'hidden', background: 'var(--surface-secondary)', marginBottom: 8 }}>
                        {member.profileUrl && <img src={member.profileUrl} alt={member.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
                      </div>
                      <div style={{ fontWeight: 600, fontSize: '0.86rem' }}>{member.name}</div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{member.character}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <MediaRail title="Recommended" accentColor="var(--accent-cyan)" items={details?.recommendations ?? []} />
            <MediaRail title="Similar Titles" accentColor="var(--accent-purple)" items={details?.similar ?? []} />
          </section>
        )}
      </div>

      {playlistModalOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Select playlist">
          <div className="modal-sheet">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h3 style={{ margin: 0 }}>Add to Playlist</h3>
              <button className="pill-btn" onClick={() => setPlaylistModalOpen(false)}>Close</button>
            </div>
            {store.playlists.length === 0 ? (
              <p style={{ color: 'var(--text-muted)' }}>No custom playlists yet. Create one in Library.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {store.playlists.map((pl) => (
                  <button
                    key={pl.id}
                    className="pill-btn"
                    style={{ justifyContent: 'space-between', width: '100%' }}
                    onClick={() => {
                      addItemToPlaylist(pl.id, activeItem);
                      setPlaylistModalOpen(false);
                    }}
                  >
                    <span>{pl.name}</span>
                    <span>{pl.items.length} items</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
