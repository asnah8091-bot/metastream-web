import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  CONTENT_COUNTRIES,
  CONTENT_LANGUAGES,
  MOVIE_GENRES,
  STREAMING_PLATFORMS,
  type MediaItem
} from '@metaserch/shared';
import { HeroCarousel } from '../components/HeroCarousel';
import { InstallPromptModal } from '../components/InstallPromptModal';
import { MediaRail } from '../components/MediaRail';
import { SegmentedPillTabs } from '../components/SegmentedPillTabs';
import { apiClient, type DiscoverPayload } from '../services/apiClient';
import {
  isRunningStandalone,
  requestEpisodeNotificationPermission,
  subscribeInstallAvailability
} from '../services/installAndNotify';
import { saveStoreState, toggleReminder, updatePreferences, useAppStore } from '../state/store';

type DiscoverSegment = 'HOME' | 'MOVIES' | 'SHOWS' | 'ANIME';

export function DiscoverPage() {
  const navigate = useNavigate();
  const store = useAppStore();
  const [visualSegment, setVisualSegment] = useState<DiscoverSegment>('HOME');
  const segmentNavTimerRef = useRef<number | null>(null);
  const [selectedPlatform, setSelectedPlatform] = useState(STREAMING_PLATFORMS[0]!.id);
  const [selectedLanguage, setSelectedLanguage] = useState(store.preferences.contentLanguage || 'HINDI');
  const [upcomingTab, setUpcomingTab] = useState<'MOVIES' | 'TV' | 'ANIME'>('MOVIES');
  const [explorerGenre, setExplorerGenre] = useState<string>('');
  const [explorerItems, setExplorerItems] = useState<MediaItem[]>([]);
  const [relevantItems, setRelevantItems] = useState<MediaItem[]>([]);
  const [data, setData] = useState<DiscoverPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showInstallModal, setShowInstallModal] = useState(false);
  const [standalone, setStandalone] = useState(() => isRunningStandalone());

  useEffect(() => {
    return subscribeInstallAvailability(() => {
      setStandalone(isRunningStandalone());
    });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    apiClient
      .getDiscover(
        {
          region: store.preferences.region,
          platform: selectedPlatform,
          language: selectedLanguage,
          adult: store.preferences.adultFilter
        },
        controller.signal
      )
      .then((res) => {
        setData(res);
        setLoading(false);
      })
      .catch((err: Error) => {
        if (err.name === 'AbortError') return;
        setError(err.message);
        setLoading(false);
      });
    return () => controller.abort();
  }, [store.preferences.region, store.preferences.adultFilter, selectedPlatform, selectedLanguage]);

  useEffect(() => {
    return () => {
      if (segmentNavTimerRef.current !== null) window.clearTimeout(segmentNavTimerRef.current);
    };
  }, []);

  const selectSegment = (next: DiscoverSegment) => {
    if (segmentNavTimerRef.current !== null) {
      window.clearTimeout(segmentNavTimerRef.current);
      segmentNavTimerRef.current = null;
    }
    setVisualSegment(next);
    if (next === 'HOME') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    segmentNavTimerRef.current = window.setTimeout(() => {
      navigate(`/browse?type=${next}`);
    }, 140);
  };

  useEffect(() => {
    const controller = new AbortController();
    const matchedGenre = MOVIE_GENRES.find((g) => String(g.id) === explorerGenre);
    apiClient
      .getCategory(
        { type: 'MOVIES', genreId: matchedGenre ? String(matchedGenre.id) : undefined, page: 1, adult: store.preferences.adultFilter },
        controller.signal
      )
      .then((res) => setExplorerItems(res.items))
      .catch(() => undefined);
    return () => controller.abort();
  }, [explorerGenre, store.preferences.adultFilter]);

  const latestWatched = store.watchHistory[0];
  useEffect(() => {
    if (!latestWatched) {
      setRelevantItems([]);
      return;
    }
    const controller = new AbortController();
    const isAni = latestWatched.tmdbId <= 0 && Boolean(latestWatched.aniListId);
    const id = isAni ? latestWatched.aniListId! : latestWatched.tmdbId;
    const typeKey = isAni ? 'ANILIST' : String(latestWatched.mediaType).toUpperCase();
    apiClient
      .getMediaDetail(typeKey, id, controller.signal)
      .then((d) => setRelevantItems(d.recommendations.length > 0 ? d.recommendations : d.similar))
      .catch(() => undefined);
    return () => controller.abort();
  }, [latestWatched?.tmdbId, latestWatched?.aniListId]);

  const currentPlatformName = STREAMING_PLATFORMS.find((p) => p.id === selectedPlatform)?.displayName ?? 'Netflix';
  const currentLangName = CONTENT_LANGUAGES.find((l) => l.id === selectedLanguage)?.displayName ?? 'Hindi';
  const currentRegionName = CONTENT_COUNTRIES.find((c) => c.code === store.preferences.region)?.displayName ?? store.preferences.region;

  const activeHeroItems = data?.heroItems ?? [];

  const activeUpcomingList = upcomingTab === 'MOVIES'
    ? (data?.upcomingMovies ?? [])
    : upcomingTab === 'TV'
      ? (data?.upcomingTv ?? [])
      : (data?.upcomingAnime ?? []);

  const handleNotifyAllUpcoming = async () => {
    await requestEpisodeNotificationPermission().catch(() => undefined);
    for (const item of activeUpcomingList.slice(0, 10)) {
      const id = `up_${item.tmdbId || item.id}`;
      if (!store.reminders.some((r) => r.id === id)) {
        toggleReminder({
          id,
          tmdbId: item.tmdbId,
          aniListId: item.aniListId,
          showTitle: item.title,
          airDate: item.releaseDate || '',
          season: 1,
          episode: 1,
          episodeName: 'Upcoming Release',
          posterUrl: item.posterUrl,
          createdAt: Date.now()
        });
      }
    }
  };

  return (
    <>
      <div className="discover-floating-header-wrap">
        <header className="discover-floating-header">
          <div className="brand-mark">
            <span>MetaStream</span>
            <span className="brand-dot" />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Link to="/calendar" className="circle-icon-btn" aria-label="Release Calendar" title="Release Calendar">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="3" y="4" width="18" height="18" rx="3" />
                <line x1="16" y1="2" x2="16" y2="6" />
                <line x1="8" y1="2" x2="8" y2="6" />
                <line x1="3" y1="10" x2="21" y2="10" />
              </svg>
            </Link>
            <Link to="/watch-later" className="circle-icon-btn" aria-label="Watch Later and Reminders" title="Saved & Reminders">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
                <path d="M13.73 21a2 2 0 0 1-3.46 0" />
              </svg>
            </Link>
            {!standalone && (
              <button className="pill-btn active" style={{ padding: '6px 11px', fontSize: '0.76rem' }} onClick={() => setShowInstallModal(true)}>
                Install App
              </button>
            )}
          </div>
        </header>
      </div>

      <HeroCarousel items={activeHeroItems} loading={loading} />

      <div style={{ padding: '0 14px' }}>
        <SegmentedPillTabs
          ariaLabel="Discover categories"
          className="category-segment-pill"
          value={visualSegment}
          onChange={selectSegment}
          options={[
            { id: 'HOME', label: 'Home' },
            { id: 'MOVIES', label: 'Movies' },
            { id: 'SHOWS', label: 'Shows' },
            { id: 'ANIME', label: 'Anime' }
          ]}
        />
      </div>

      <main className="page-container">
        {error && (
          <div className="surface-card" style={{ padding: 14, marginBottom: 14, borderColor: 'var(--accent-red)' }}>
            <strong>Catalog Error:</strong> {error}.
          </div>
        )}

        {store.watchHistory.length > 0 && (
          <section className="rail-section" style={{ marginTop: 12 }}>
            <div className="rail-header">
              <div className="rail-title-block">
                <span className="section-accent-bar" style={{ background: 'var(--accent-red)' }} />
                <h2 className="rail-title">Continue Watching</h2>
              </div>
              <button
                className="see-all-link"
                style={{ color: 'var(--accent-red)' }}
                onClick={() => saveStoreState({ ...store, watchHistory: [] })}
              >
                Clear
              </button>
            </div>
            <div className="continue-scroll">
              {store.watchHistory.slice(0, 12).map((h) => {
                const isAniOnly = h.tmdbId <= 0 && Boolean(h.aniListId);
                const navId = isAniOnly ? h.aniListId! : h.tmdbId || h.mediaId;
                const navType = isAniOnly ? 'anilist' : String(h.mediaType).toLowerCase();
                const pct = h.durationMs > 0 ? Math.round((h.positionMs / h.durationMs) * 100) : 0;
                const subLabel = h.episodeBadge || (h.seasonNumber > 0 ? `S${h.seasonNumber}:E${h.episodeNumber}` : '');
                const watchHref = `/watch/${navType}/${navId}${h.seasonNumber > 0 ? `?season=${h.seasonNumber}&episode=${h.episodeNumber}` : ''}`;

                return (
                  <Link key={`${navType}-${navId}-${h.seasonNumber}-${h.episodeNumber}`} to={watchHref} className="continue-card">
                    <img src={h.backdropUrl || h.posterUrl} alt={h.title} loading="lazy" />
                    <div className="continue-play-center">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="#ffffff">
                        <polygon points="8,5 19,12 8,19" />
                      </svg>
                    </div>
                    <div style={{ position: 'absolute', top: 8, left: 8 }}>
                      <span className="badge badge-rating">HD</span>
                    </div>
                    <div className="continue-card-overlay">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <strong style={{ fontSize: '0.84rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {h.title}
                        </strong>
                        {subLabel && (
                          <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)', flexShrink: 0 }}>{subLabel}</span>
                        )}
                      </div>
                    </div>
                    <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 3, background: 'rgba(255,255,255,0.2)' }}>
                      <div style={{ width: `${Math.min(100, Math.max(4, pct))}%`, height: '100%', background: 'var(--accent-red)' }} />
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>
        )}

        <MediaRail
          title="TOP 10 on MetaStream"
          subtitle="The most watched titles right now"
          accentColor="var(--accent-star)"
          items={(data?.trendingMovies ?? []).slice(0, 10)}
          seeAllTo="/browse?type=MOVIES&sort=POPULAR"
          showRanks
          loading={loading}
        />

        <MediaRail
          title="Trending TV Series"
          subtitle="Popular episodic shows this week"
          accentColor="var(--accent-red)"
          items={data?.trendingTv ?? []}
          seeAllTo="/browse?type=SHOWS&sort=POPULAR"
          loading={loading}
        />

        <MediaRail
          title="Top Anime"
          subtitle="Trending and top seasonal series"
          accentColor="var(--accent-cyan)"
          items={data?.trendingAnime ?? []}
          seeAllTo="/browse?type=ANIME&sort=POPULAR"
          loading={loading}
        />

        <MediaRail
          title="Ongoing TV Shows"
          subtitle="Airing new episodes this week"
          accentColor="var(--accent-green)"
          items={data?.ongoingTv ?? []}
          seeAllTo="/browse?type=SHOWS&ongoing=true"
          loading={loading}
        />

        <MediaRail
          title="Ongoing Anime"
          subtitle="Currently airing Simulcast episodes"
          accentColor="var(--accent-green)"
          items={data?.ongoingAnime ?? []}
          seeAllTo="/browse?type=ANIME&ongoing=true"
          loading={loading}
        />

        <section className="rail-section">
          <div className="rail-header" style={{ flexWrap: 'wrap' }}>
            <div className="rail-title-block">
              <span className="section-accent-bar" style={{ background: 'var(--accent-red)' }} />
              <div>
                <h2 className="rail-title">Upcoming</h2>
                <div className="rail-subtitle">Coming soon to screen in {currentRegionName}</div>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <button className="see-all-link" onClick={() => void handleNotifyAllUpcoming()}>
                Notify All
              </button>
              <select
                aria-label="Select region"
                value={store.preferences.region}
                onChange={(e) => updatePreferences({ region: e.target.value })}
                className="pill-btn"
                style={{ padding: '4px 10px', fontSize: '0.78rem' }}
              >
                {CONTENT_COUNTRIES.filter((c) => c.code).map((country) => (
                  <option key={country.id} value={country.code} style={{ background: '#101B2E' }}>
                    {country.code} - {country.displayName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, gap: 8, flexWrap: 'wrap' }}>
            <SegmentedPillTabs
              ariaLabel="Upcoming release categories"
              className="seg-dock-fit"
              size="sm"
              value={upcomingTab}
              onChange={setUpcomingTab}
              options={[
                { id: 'MOVIES', label: 'Movies' },
                { id: 'TV', label: 'TV Shows' },
                { id: 'ANIME', label: 'Anime' }
              ]}
            />
            <Link
              to={`/browse?type=${upcomingTab === 'MOVIES' ? 'MOVIES' : upcomingTab === 'TV' ? 'SHOWS' : 'ANIME'}&upcoming=true&region=${store.preferences.region}`}
              className="see-all-link"
            >
              See All &gt;
            </Link>
          </div>

          <div key={upcomingTab} className="rail-scroll rail-reveal-stage">
            {activeUpcomingList.map((item) => {
              const isAniListOnly = item.tmdbId <= 0 && Boolean(item.aniListId);
              const targetId = item.tmdbId > 0 ? item.tmdbId : (item.aniListId || item.id);
              const typePath = isAniListOnly ? 'anilist' : String(item.mediaType).toLowerCase();
              const dateFmt = item.releaseDate
                ? new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${item.releaseDate.slice(0, 10)}T00:00:00Z`))
                : 'TBA';
              return (
                <Link key={`up-${item.id}`} to={`/detail/${typePath}/${targetId}`} state={{ mediaItem: item }} className="media-card">
                  <div className="media-poster-wrap">
                    {item.posterUrl && <img src={item.posterUrl} alt={item.title} loading="lazy" />}
                    <div className="badge-row">
                      <span className="badge badge-upcoming">UPCOMING</span>
                    </div>
                  </div>
                  <div className="media-card-body">
                    <div className="media-title">{item.title}</div>
                    <div className="media-sub">{dateFmt} ({store.preferences.region})</div>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>

        <MediaRail
          title="Explore by Genre & Year"
          subtitle="All Movies, TV Shows & Anime"
          accentColor="var(--accent-red)"
          items={explorerItems}
          seeAllTo={`/browse?type=MOVIES${explorerGenre ? `&genreId=${explorerGenre}` : ''}`}
          rightSlot={
            <select
              aria-label="Filter genre explorer"
              value={explorerGenre}
              onChange={(e) => setExplorerGenre(e.target.value)}
              className="pill-btn"
              style={{ padding: '5px 10px', fontSize: '0.78rem' }}
            >
              <option value="" style={{ background: '#101B2E' }}>Filter: All</option>
              {MOVIE_GENRES.map((g) => (
                <option key={g.id} value={String(g.id)} style={{ background: '#101B2E' }}>{g.name}</option>
              ))}
            </select>
          }
        />

        <section className="rail-section">
          <div className="rail-header" style={{ flexWrap: 'wrap' }}>
            <div className="rail-title-block">
              <span className="section-accent-bar" style={{ background: 'var(--accent-purple)' }} />
              <div>
                <h2 className="rail-title">Streaming Platform Explorer: {currentPlatformName}</h2>
                <div className="rail-subtitle">Originals and trending series across services</div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {STREAMING_PLATFORMS.map((p) => (
                <button
                  key={p.id}
                  onClick={() => setSelectedPlatform(p.id)}
                  className={`pill-btn ${selectedPlatform === p.id ? 'red-active' : ''}`}
                  style={{ fontSize: '0.76rem', padding: '5px 11px' }}
                >
                  {p.displayName}
                </button>
              ))}
            </div>
          </div>
          <MediaRail
            title={`${currentPlatformName} Movies`}
            accentColor="var(--accent-purple)"
            items={data?.platformMovies ?? []}
            seeAllTo={`/browse?type=MOVIES&platform=${selectedPlatform}`}
            loading={loading}
          />
          <MediaRail
            title={`${currentPlatformName} Shows`}
            accentColor="var(--accent-purple)"
            items={data?.platformTv ?? []}
            seeAllTo={`/browse?type=SHOWS&platform=${selectedPlatform}`}
            loading={loading}
          />
        </section>

        <section className="rail-section">
          <div className="rail-header" style={{ flexWrap: 'wrap' }}>
            <div className="rail-title-block">
              <span className="section-accent-bar" style={{ background: 'var(--accent-cyan)' }} />
              <div>
                <h2 className="rail-title">Regional Language Cinema: {currentLangName}</h2>
                <div className="rail-subtitle">Filter regional cinema and series</div>
              </div>
            </div>
            <select
              aria-label="Filter by language"
              value={selectedLanguage}
              onChange={(e) => {
                setSelectedLanguage(e.target.value);
                updatePreferences({ contentLanguage: e.target.value });
              }}
              className="pill-btn"
            >
              {CONTENT_LANGUAGES.filter((l) => l.isoCode).map((lang) => (
                <option key={lang.id} value={lang.id} style={{ background: '#101B2E' }}>
                  {lang.displayName}
                </option>
              ))}
            </select>
          </div>
          <MediaRail
            title={`${currentLangName} Movies`}
            accentColor="var(--accent-cyan)"
            items={data?.langMovies ?? []}
            seeAllTo={`/browse?type=MOVIES&language=${selectedLanguage}`}
            loading={loading}
          />
          <MediaRail
            title={`${currentLangName} Shows`}
            accentColor="var(--accent-cyan)"
            items={data?.langTv ?? []}
            seeAllTo={`/browse?type=SHOWS&language=${selectedLanguage}`}
            loading={loading}
          />
        </section>

        {latestWatched && relevantItems.length > 0 && (
          <MediaRail
            title="Relevant for You"
            subtitle={`Because you watched ${latestWatched.title}`}
            accentColor="var(--accent-cyan)"
            items={relevantItems}
            rightSlot={<span style={{ fontSize: '0.76rem', fontWeight: 800, color: 'var(--accent-cyan)' }}>HISTORY PICK</span>}
          />
        )}

        <MediaRail
          title="Top Rated Movies"
          accentColor="var(--accent-star)"
          items={data?.topMovies ?? []}
          seeAllTo="/browse?type=MOVIES&sort=TOP_RATED"
          loading={loading}
        />

        <MediaRail
          title="Top Rated TV Series"
          accentColor="var(--accent-star)"
          items={data?.topTv ?? []}
          seeAllTo="/browse?type=SHOWS&sort=TOP_RATED"
          loading={loading}
        />

        <div style={{ marginTop: 22, display: 'flex', justifyContent: 'center' }}>
          <button className="pill-btn" onClick={() => navigate('/settings')}>
            App Settings &amp; Backups
          </button>
        </div>
      </main>

      <InstallPromptModal open={showInstallModal} onClose={() => setShowInstallModal(false)} />
    </>
  );
}
