import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ANIME_GENRES,
  CONTENT_COUNTRIES,
  CONTENT_LANGUAGES,
  SEARCH_GENRES,
  STREAMING_PLATFORMS,
  type CategoryType,
  type MediaItem
} from '@metaserch/shared';
import { GlassPopoverSelect, type PopoverOption } from '../components/GlassPopoverSelect';
import { HeroCarousel } from '../components/HeroCarousel';
import { InstallPromptModal } from '../components/InstallPromptModal';
import { MediaRail, SeeAllLink } from '../components/MediaRail';
import { SegmentedPillTabs } from '../components/SegmentedPillTabs';
import { apiClient, type DiscoverPayload } from '../services/apiClient';
import {
  isRunningStandalone,
  requestEpisodeNotificationPermission,
  subscribeInstallAvailability
} from '../services/installAndNotify';
import { saveStoreState, toggleReminder, updatePreferences, useAppStore } from '../state/store';
import {
  ALL_BROWSE_CATEGORIES,
  BROWSE_YEAR_OPTIONS,
  availableUnifiedGenresFor,
  buildBrowseQueryParams,
  isAllCategoriesSelected,
  supportsCategoryGenre
} from './searchHelpers';

type DiscoverSegment = 'HOME' | 'MOVIES' | 'SHOWS' | 'ANIME';

const EXPLORER_TYPE_OPTIONS: PopoverOption[] = [
  { value: 'MOVIES', label: 'Movies' },
  { value: 'SHOWS', label: 'TV Shows' },
  { value: 'ANIME', label: 'Anime' }
];

export function DiscoverPage() {
  const navigate = useNavigate();
  const store = useAppStore();
  const [visualSegment, setVisualSegment] = useState<DiscoverSegment>('HOME');
  const segmentNavTimerRef = useRef<number | null>(null);
  const [selectedPlatform, setSelectedPlatform] = useState(STREAMING_PLATFORMS[0]!.id);
  const [selectedLanguage, setSelectedLanguage] = useState(store.preferences.contentLanguage || 'HINDI');
  const [upcomingTab, setUpcomingTab] = useState<'MOVIES' | 'TV' | 'ANIME'>('MOVIES');
  const [explorerCategories, setExplorerCategories] = useState<CategoryType[]>(ALL_BROWSE_CATEGORIES);
  const [explorerGenreIds, setExplorerGenreIds] = useState<string[]>([]);
  const [explorerYears, setExplorerYears] = useState<number[]>([]);
  const [explorerItems, setExplorerItems] = useState<MediaItem[]>([]);
  const [explorerLoading, setExplorerLoading] = useState(true);
  const [relevantItems, setRelevantItems] = useState<MediaItem[]>([]);
  const [data, setData] = useState<DiscoverPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showInstallModal, setShowInstallModal] = useState(false);
  const [standalone, setStandalone] = useState(() => isRunningStandalone());
  const [headerCompact, setHeaderCompact] = useState(false);
  const compactRef = useRef(false);
  const scrollStateRef = useRef({ lastY: 0, lastTransitionAt: 0, upAccum: 0 });

  useEffect(() => {
    const onScroll = () => {
      const y = Math.max(0, window.scrollY || window.pageYOffset || 0);
      const st = scrollStateRef.current;
      const delta = y - st.lastY;
      st.lastY = y;
      const now = performance.now();

      if (delta > 0) {
        st.upAccum = 0;
      } else if (delta < 0) {
        st.upAccum += -delta;
      }

      const cooldown = now - st.lastTransitionAt < 260;
      if (!compactRef.current) {
        if (!cooldown && y >= 64 && delta > 0) {
          compactRef.current = true;
          st.lastTransitionAt = now;
          st.upAccum = 0;
          setHeaderCompact(true);
        }
      } else if (y <= 24 || (!cooldown && delta < 0 && st.upAccum >= 28)) {
        compactRef.current = false;
        st.lastTransitionAt = now;
        st.upAccum = 0;
        setHeaderCompact(false);
      }
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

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

  const allExplorerCats = isAllCategoriesSelected(explorerCategories);
  const hasCustomExplorer = !allExplorerCats || explorerGenreIds.length > 0 || explorerYears.length > 0;
  const explorerCatsKey = explorerCategories.join(',');
  const explorerGenresKey = explorerGenreIds.join(',');
  const explorerYearsKey = explorerYears.join(',');

  const selectedExplorerSpecs = useMemo(
    () => SEARCH_GENRES.filter((spec) => explorerGenreIds.includes(spec.id)),
    [explorerGenreIds]
  );

  const explorerSubtitle = useMemo(() => {
    if (!hasCustomExplorer) return 'All Movies, TV Shows & Anime';
    const catPart = allExplorerCats
      ? 'All Types'
      : explorerCategories.map((c) => (c === 'MOVIES' ? 'Movies' : c === 'SHOWS' ? 'TV Shows' : 'Anime')).join(' + ');
    const genrePart =
      selectedExplorerSpecs.length === 0
        ? null
        : selectedExplorerSpecs.length <= 2
          ? selectedExplorerSpecs.map((s) => s.name).join(', ')
          : `${selectedExplorerSpecs[0]!.name} +${selectedExplorerSpecs.length - 1} genres`;
    const yearPart =
      explorerYears.length === 0
        ? null
        : explorerYears.length <= 2
          ? explorerYears.join(', ')
          : `${explorerYears[0]} +${explorerYears.length - 1} yrs`;
    return [catPart, genrePart, yearPart].filter(Boolean).join(' • ');
  }, [hasCustomExplorer, allExplorerCats, explorerCategories, selectedExplorerSpecs, explorerYears]);

  const explorerGenreOptions: PopoverOption[] = useMemo(
    () => availableUnifiedGenresFor(explorerCategories).map((g) => ({ value: g.id, label: g.name })),
    [explorerCategories]
  );

  const explorerYearOptions: PopoverOption[] = useMemo(
    () => BROWSE_YEAR_OPTIONS.map((y) => ({ value: String(y), label: String(y) })),
    []
  );

  const regionOptions: PopoverOption[] = useMemo(
    () =>
      CONTENT_COUNTRIES.filter((c) => c.code).map((country) => ({
        value: country.code,
        label: `${country.code} - ${country.displayName}`
      })),
    []
  );

  const platformOptions: PopoverOption[] = useMemo(
    () =>
      STREAMING_PLATFORMS.map((p) => ({
        value: p.id,
        label: p.displayName
      })),
    []
  );

  const languageOptions: PopoverOption[] = useMemo(
    () =>
      CONTENT_LANGUAGES.filter((l) => l.isoCode).map((lang) => ({
        value: lang.id,
        label: lang.displayName
      })),
    []
  );

  const handleExplorerTypesChange = (vals: string[]) => {
    const valid = ALL_BROWSE_CATEGORIES.filter((c) => vals.includes(c));
    const nextCats = valid.length === 0 || valid.length === ALL_BROWSE_CATEGORIES.length
      ? ALL_BROWSE_CATEGORIES
      : valid;
    setExplorerCategories(nextCats);
    const allowed = availableUnifiedGenresFor(nextCats);
    setExplorerGenreIds((prev) => prev.filter((id) => allowed.some((g) => g.id === id)));
  };

  const explorerPrimaryCat = explorerCategories[0] ?? 'MOVIES';
  const explorerSeeAllParams = useMemo(() => {
    const primaryIds = selectedExplorerSpecs
      .map((spec) => {
        if (explorerPrimaryCat === 'MOVIES') return spec.movieGenreId ? String(spec.movieGenreId) : null;
        if (explorerPrimaryCat === 'SHOWS') return spec.tvGenreId ? String(spec.tvGenreId) : null;
        const animeName = (spec.animeGenreName || spec.name).toLowerCase();
        const match = ANIME_GENRES.find((a) => a.name.toLowerCase() === animeName);
        return match ? String(match.id) : null;
      })
      .filter((id): id is string => Boolean(id));
    return buildBrowseQueryParams({
      type: explorerPrimaryCat,
      sort: 'POPULAR',
      genreIds: primaryIds,
      years: explorerYears
    }).toString();
  }, [explorerPrimaryCat, selectedExplorerSpecs, explorerYears]);

  useEffect(() => {
    const controller = new AbortController();
    setExplorerLoading(true);
    if (!hasCustomExplorer) {
      apiClient
        .getCategory({ type: 'MOVIES', page: 1, adult: store.preferences.adultFilter }, controller.signal)
        .then((res) => {
          setExplorerItems(res.items);
          setExplorerLoading(false);
        })
        .catch((err: Error) => {
          if (err.name === 'AbortError') return;
          setExplorerLoading(false);
        });
      return () => controller.abort();
    }

    const baseCats = explorerCategories.length > 0 ? explorerCategories : ALL_BROWSE_CATEGORIES;
    const filteredCats = selectedExplorerSpecs.length === 0
      ? baseCats
      : baseCats.filter((cat) => selectedExplorerSpecs.some((spec) => supportsCategoryGenre(spec, cat)));
    const activeCats = filteredCats.length > 0 ? filteredCats : baseCats;

    Promise.all(
      activeCats.map(async (cat) => {
        if (cat === 'ANIME') {
          const animeGenres = selectedExplorerSpecs
            .filter((s) => supportsCategoryGenre(s, 'ANIME'))
            .map((s) => s.animeGenreName || s.name);
          const res = await apiClient
            .getAnimeCategory({ sort: 'POPULAR', genres: animeGenres, years: explorerYears, page: 1 }, controller.signal)
            .catch(() => ({ items: [] as MediaItem[] }));
          return res.items;
        }
        const ids = selectedExplorerSpecs
          .map((s) => (cat === 'MOVIES' ? s.movieGenreId : s.tvGenreId))
          .filter((id): id is number => id !== null && id > 0)
          .map(String);
        const res = await apiClient
          .getCategory(
            { type: cat, sort: 'POPULAR', genreId: ids.join(','), years: explorerYears, page: 1, adult: store.preferences.adultFilter },
            controller.signal
          )
          .catch(() => ({ items: [] as MediaItem[] }));
        return res.items;
      })
    )
      .then((lists) => {
        const seen = new Set<string>();
        const interleaved: MediaItem[] = [];
        const maxLen = Math.max(0, ...lists.map((l) => l.length));
        for (let i = 0; i < maxLen && interleaved.length < 24; i++) {
          for (const list of lists) {
            const item = list[i];
            if (!item || !item.posterUrl) continue;
            const key = `${item.mediaType}:${item.tmdbId > 0 ? item.tmdbId : (item.aniListId || item.id)}`;
            if (seen.has(key)) continue;
            seen.add(key);
            interleaved.push(item);
            if (interleaved.length >= 24) break;
          }
        }
        setExplorerItems(interleaved);
        setExplorerLoading(false);
      })
      .catch((err: Error) => {
        if (err.name === 'AbortError') return;
        setExplorerLoading(false);
      });

    return () => controller.abort();
  }, [hasCustomExplorer, explorerCatsKey, explorerGenresKey, explorerYearsKey, store.preferences.adultFilter]);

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
        <div className={`discover-header-spacer left ${headerCompact ? 'is-compact' : ''}`} aria-hidden="true" />
        <header className={`discover-floating-header ${headerCompact ? 'is-compact' : ''}`}>
          <button
            type="button"
            className="brand-mark"
            aria-label="MetaStream scroll to top"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          >
            <span>MetaStream</span>
            <span className="brand-dot" />
          </button>

          <div className={`discover-header-actions ${headerCompact ? 'is-compact' : ''}`}>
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
        <div className="discover-header-spacer right" aria-hidden="true" />
      </div>

      <section className="discover-hero-stage">
        <HeroCarousel items={activeHeroItems} loading={loading} />

        <div className={`discover-segment-overlay ${(loading || activeHeroItems.length > 0) ? 'has-hero' : ''}`}>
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
      </section>

      <main className={`page-container ${(loading || activeHeroItems.length > 0) ? 'discover-main-with-hero' : ''}`.trim()}>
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
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <button
                  className="see-all-link"
                  style={{ color: 'var(--accent-red)' }}
                  onClick={() => saveStoreState({ ...store, watchHistory: [] })}
                >
                  Clear
                </button>
                <SeeAllLink to="/watch-later?tab=continue-watching" />
              </div>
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

        <section className="rail-section">
          <div className="rail-header" style={{ flexWrap: 'wrap' }}>
            <div className="rail-title-block">
              <span className="section-accent-bar" style={{ background: 'var(--accent-red)' }} />
              <div>
                <h2 className="rail-title">Browse by Provider</h2>
                <div className="rail-subtitle">Streaming platform exclusives</div>
              </div>
            </div>
            <GlassPopoverSelect
              ariaLabel="Select streaming provider"
              columns={2}
              value={selectedPlatform}
              onChange={setSelectedPlatform}
              options={platformOptions}
              style={{ padding: '5px 12px', fontSize: '0.82rem' }}
            />
          </div>
          <MediaRail
            subHeader
            title={`Movies on ${currentPlatformName}`}
            items={data?.platformMovies ?? []}
            seeAllTo={`/browse?type=MOVIES&platform=${selectedPlatform}`}
            loading={loading}
          />
          <MediaRail
            subHeader
            title={`TV Series on ${currentPlatformName}`}
            items={data?.platformTv ?? []}
            seeAllTo={`/browse?type=SHOWS&platform=${selectedPlatform}`}
            loading={loading}
          />
        </section>

        <section className="rail-section">
          <div className="rail-header" style={{ flexWrap: 'wrap' }}>
            <div className="rail-title-block">
              <span className="section-accent-bar" style={{ background: 'var(--accent-red)' }} />
              <div>
                <h2 className="rail-title">Browse by Language</h2>
                <div className="rail-subtitle">Explore cinema by spoken language</div>
              </div>
            </div>
            <GlassPopoverSelect
              ariaLabel="Filter by language"
              columns={2}
              value={selectedLanguage}
              onChange={(langId) => {
                setSelectedLanguage(langId);
                updatePreferences({ contentLanguage: langId });
              }}
              options={languageOptions}
              style={{ padding: '5px 12px', fontSize: '0.82rem' }}
            />
          </div>
          <MediaRail
            subHeader
            title={`${currentLangName} Movies`}
            items={data?.langMovies ?? []}
            seeAllTo={`/browse?type=MOVIES&language=${selectedLanguage}`}
            loading={loading}
          />
          <MediaRail
            subHeader
            title={`${currentLangName} Series & Shows`}
            items={data?.langTv ?? []}
            seeAllTo={`/browse?type=SHOWS&language=${selectedLanguage}`}
            loading={loading}
          />
        </section>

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

        <MediaRail
          title="Explore by Genre & Year"
          subtitle={explorerSubtitle}
          accentColor="var(--accent-red)"
          items={explorerItems}
          loading={explorerLoading}
          seeAllTo={`/browse?${explorerSeeAllParams}`}
          rightSlot={
            hasCustomExplorer ? (
              <button
                type="button"
                className="see-all-link"
                style={{ color: 'var(--accent-red)' }}
                onClick={() => {
                  setExplorerCategories(ALL_BROWSE_CATEGORIES);
                  setExplorerGenreIds([]);
                  setExplorerYears([]);
                }}
              >
                Clear
              </button>
            ) : undefined
          }
          filterBarSlot={
            <div className="explorer-filter-strip">
              <GlassPopoverSelect
                multiple
                ariaLabel="Filter explorer media types"
                labelPrefix="Type"
                anyLabel="All types"
                columns={1}
                options={EXPLORER_TYPE_OPTIONS}
                values={allExplorerCats ? [] : explorerCategories}
                onChange={handleExplorerTypesChange}
                style={{ padding: '5px 12px', fontSize: '0.78rem' }}
              />
              <GlassPopoverSelect
                multiple
                ariaLabel="Filter explorer genres"
                labelPrefix="Genre"
                anyLabel="Any genre"
                columns={2}
                options={explorerGenreOptions}
                values={explorerGenreIds}
                onChange={setExplorerGenreIds}
                style={{ padding: '5px 12px', fontSize: '0.78rem' }}
              />
              <GlassPopoverSelect
                multiple
                ariaLabel="Filter explorer years"
                labelPrefix="Year"
                anyLabel="Any year"
                columns={2}
                options={explorerYearOptions}
                values={explorerYears.map(String)}
                onChange={(vals) =>
                  setExplorerYears(vals.map(Number).filter((n) => n > 0).sort((a, b) => b - a))
                }
                style={{ padding: '5px 12px', fontSize: '0.78rem' }}
              />
            </div>
          }
          emptyMessage="No titles found for this combination. Try widening genres or years."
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
              <GlassPopoverSelect
                ariaLabel="Select region"
                columns={2}
                value={store.preferences.region}
                onChange={(code) => updatePreferences({ region: code })}
                options={regionOptions}
                style={{ padding: '4px 10px', fontSize: '0.78rem' }}
              />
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
            <SeeAllLink
              to={`/browse?type=${upcomingTab === 'MOVIES' ? 'MOVIES' : upcomingTab === 'TV' ? 'SHOWS' : 'ANIME'}&upcoming=true&region=${store.preferences.region}`}
            />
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

        {latestWatched && relevantItems.length > 0 && (
          <MediaRail
            title="Relevant for You"
            subtitle={`Because you watched ${latestWatched.title}`}
            accentColor="var(--accent-cyan)"
            items={relevantItems}
            rightSlot={<span style={{ fontSize: '0.76rem', fontWeight: 800, color: 'var(--accent-cyan)' }}>HISTORY PICK</span>}
          />
        )}

        <footer className="discover-legal-footer" aria-label="Legal and policy links">
          <div className="discover-legal-links">
            <Link to="/legal?tab=disclaimer">Disclaimer</Link>
            <Link to="/legal?tab=terms">Terms</Link>
            <Link to="/legal?tab=privacy">Privacy</Link>
            <Link to="/legal?tab=dmca">DMCA</Link>
            <Link to="/legal?tab=attribution">Attribution</Link>
          </div>
          <p className="discover-legal-note">
            MetaStream indexes external metadata and third-party embeds; no media files are hosted on this server.
          </p>
        </footer>
      </main>

      <InstallPromptModal open={showInstallModal} onClose={() => setShowInstallModal(false)} />
    </>
  );
}
