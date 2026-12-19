import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ANIME_GENRES,
  CONTENT_LANGUAGES,
  MOVIE_GENRES,
  SEARCH_GENRES,
  STREAMING_PLATFORMS,
  TV_GENRES,
  isCamQuality,
  parseCommaSeparatedYears,
  type CategoryType,
  type MediaItem,
  type SortOption
} from '@metaserch/shared';
import { GlassPopoverSelect, type PopoverOption } from '../components/GlassPopoverSelect';
import { HeroCarousel } from '../components/HeroCarousel';
import { MediaCard } from '../components/MediaCard';
import { MediaRail } from '../components/MediaRail';
import { SegmentedPillTabs } from '../components/SegmentedPillTabs';
import { apiClient } from '../services/apiClient';
import { useAppStore } from '../state/store';
import {
  BROWSE_YEAR_OPTIONS,
  getMediaItemUniqueKey,
  mergeUniqueMediaPage,
  shouldTriggerScrollLoadMore
} from './searchHelpers';

function buildShowcaseCopy(params: {
  type: CategoryType;
  upcoming: boolean;
  ongoing: boolean;
  platform: string;
  language: string;
}): { title: string; subtitle: string; badge: string; accentColor: string } {
  const { type, upcoming, ongoing, platform, language } = params;
  const platObj = platform ? STREAMING_PLATFORMS.find((p) => p.id.toUpperCase() === platform.toUpperCase()) : undefined;
  const langObj = language ? CONTENT_LANGUAGES.find((l) => l.id.toUpperCase() === language.toUpperCase()) : undefined;

  if (ongoing) {
    return type === 'ANIME'
      ? {
          title: 'Ongoing Anime',
          subtitle: 'Anime series with episodes currently airing',
          badge: 'AIRING NOW',
          accentColor: 'var(--accent-purple)'
        }
      : {
          title: 'Ongoing TV Shows',
          subtitle: 'Series with episodes currently airing',
          badge: 'AIRING NOW',
          accentColor: 'var(--accent-cyan)'
        };
  }
  if (upcoming) {
    if (type === 'MOVIES') {
      return {
        title: 'Upcoming Movies',
        subtitle: 'Upcoming theatrical and streaming schedule',
        badge: 'COMING SOON',
        accentColor: 'var(--accent-red)'
      };
    }
    if (type === 'SHOWS') {
      return {
        title: 'Upcoming TV Shows',
        subtitle: 'New and returning series premiering soon',
        badge: 'COMING SOON',
        accentColor: 'var(--accent-cyan)'
      };
    }
    return {
      title: 'Upcoming Anime',
      subtitle: 'Upcoming seasonal Japanese anime releases',
      badge: 'COMING SOON',
      accentColor: 'var(--accent-purple)'
    };
  }
  if (platObj && type !== 'ANIME') {
    return type === 'SHOWS'
      ? {
          title: `TV Shows on ${platObj.displayName}`,
          subtitle: `Popular series streaming on ${platObj.displayName}`,
          badge: platObj.displayName.toUpperCase(),
          accentColor: 'var(--accent-cyan)'
        }
      : {
          title: `Movies on ${platObj.displayName}`,
          subtitle: `Popular and top titles streaming on ${platObj.displayName}`,
          badge: platObj.displayName.toUpperCase(),
          accentColor: 'var(--accent-red)'
        };
  }
  if (langObj && type !== 'ANIME') {
    return type === 'SHOWS'
      ? {
          title: `${langObj.displayName} Shows`,
          subtitle: `Series and regional drama in ${langObj.displayName}`,
          badge: langObj.displayName.toUpperCase(),
          accentColor: 'var(--accent-cyan)'
        }
      : {
          title: `${langObj.displayName} Movies`,
          subtitle: `Popular cinema and regional releases in ${langObj.displayName}`,
          badge: langObj.displayName.toUpperCase(),
          accentColor: 'var(--accent-red)'
        };
  }
  if (type === 'SHOWS') {
    return {
      title: 'All TV Shows',
      subtitle: 'Stream complete seasons, trending series and episodes',
      badge: 'ALL TV SHOWS',
      accentColor: 'var(--accent-cyan)'
    };
  }
  if (type === 'ANIME') {
    return {
      title: 'All Anime',
      subtitle: 'Top Japanese anime series, movies and seasonal releases',
      badge: 'ALL ANIME',
      accentColor: 'var(--accent-purple)'
    };
  }
  return {
    title: 'All Movies',
    subtitle: 'Discover the latest blockbusters, cinema releases and classics',
    badge: 'ALL MOVIES',
    accentColor: 'var(--accent-red)'
  };
}

function getDetailHref(item: MediaItem): string {
  const isAniListOnly = item.tmdbId <= 0 && Boolean(item.aniListId);
  const targetId = item.tmdbId > 0 ? item.tmdbId : item.aniListId || item.id;
  const typePath = isAniListOnly ? 'anilist' : String(item.mediaType).toLowerCase();
  return `/detail/${typePath}/${targetId}`;
}

export function CategoryBrowsePage() {
  const store = useAppStore();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const gridRef = useRef<HTMLDivElement | null>(null);
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);

  const rawType = (searchParams.get('type')?.toUpperCase() || 'MOVIES');
  const type: CategoryType = rawType === 'SHOWS' || rawType === 'TV' ? 'SHOWS' : rawType === 'ANIME' ? 'ANIME' : 'MOVIES';
  const rawSort = (searchParams.get('sort')?.toUpperCase() || 'POPULAR');
  const sort: SortOption = rawSort === 'TOP_RATED' ? 'TOP_RATED' : rawSort === 'LATEST' ? 'LATEST' : 'POPULAR';
  const rawGenreParam = searchParams.get('genreId') || '';
  const rawYearParam = searchParams.get('year') || '';
  const rawYearsParam = searchParams.get('years') || '';
  const platform = type === 'ANIME' ? '' : (searchParams.get('platform') || '');
  const language = type === 'ANIME' ? '' : (searchParams.get('language') || '');
  const region = searchParams.get('region') || store.preferences.region;
  const upcoming = searchParams.get('upcoming') === 'true';
  const ongoing = searchParams.get('ongoing') === 'true';
  const hideCam = type === 'MOVIES' && searchParams.get('hideCam') === '1';

  const [items, setItems] = useState<MediaItem[]>([]);
  const [trendingCache, setTrendingCache] = useState<MediaItem[]>([]);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);

  const genreOptions = type === 'ANIME' ? ANIME_GENRES : type === 'SHOWS' ? TV_GENRES : MOVIE_GENRES;

  const selectedGenreIds = useMemo(
    () =>
      Array.from(
        new Set(
          rawGenreParam
            .split(',')
            .map((s) => s.trim())
            .filter((id) => genreOptions.some((g) => String(g.id) === id))
        )
      ),
    [rawGenreParam, genreOptions]
  );

  const selectedYears = useMemo(
    () => parseCommaSeparatedYears(rawYearParam, rawYearsParam),
    [rawYearParam, rawYearsParam]
  );

  const selectedGenreKey = selectedGenreIds.join(',');
  const selectedYearsKey = selectedYears.join(',');
  const typeScopeKey = `${type}|${platform}|${language}|${upcoming}|${ongoing}`;
  const fullScopeKey = `${typeScopeKey}|${sort}|${selectedGenreKey}|${selectedYearsKey}|${region}|${store.preferences.adultFilter}`;
  const prevFullScopeRef = useRef(fullScopeKey);
  const prevTypeScopeRef = useRef(typeScopeKey);
  const isFetchingRef = useRef(false);
  const paginationStateRef = useRef({
    itemCount: 0,
    loading: true,
    loadingMore: false,
    hasMore: true,
    loadMoreError: false
  });
  paginationStateRef.current = {
    itemCount: items.length,
    loading,
    loadingMore,
    hasMore,
    loadMoreError
  };

  const selectedGenreNames = useMemo(
    () => genreOptions.filter((g) => selectedGenreIds.includes(String(g.id))).map((g) => g.name),
    [genreOptions, selectedGenreIds]
  );

  const genrePopoverOptions: PopoverOption[] = useMemo(
    () => genreOptions.map((g) => ({ value: String(g.id), label: g.name })),
    [genreOptions]
  );

  const yearPopoverOptions: PopoverOption[] = useMemo(
    () => BROWSE_YEAR_OPTIONS.map((y) => ({ value: String(y), label: String(y) })),
    []
  );

  const providerPopoverOptions: PopoverOption[] = useMemo(
    () => [
      { value: '', label: 'Any provider' },
      ...STREAMING_PLATFORMS.map((p) => ({ value: p.id, label: p.displayName }))
    ],
    []
  );

  const languagePopoverOptions: PopoverOption[] = useMemo(
    () =>
      CONTENT_LANGUAGES.map((l) => ({
        value: l.id === 'ALL' ? '' : l.id,
        label: l.id === 'ALL' ? 'Any language' : l.displayName
      })),
    []
  );

  const updateParam = (key: string, val: string) => {
    const next = new URLSearchParams(searchParams);
    if (key === 'type') {
      if (val === type) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      next.delete('genreId');
      if (val === 'ANIME') {
        next.delete('platform');
        next.delete('language');
      }
    }
    if (val) next.set(key, val);
    else next.delete(key);
    setPage(1);
    setSearchParams(next);
  };

  const applyFilters = (nextGenreIds: string[], nextYears: number[]) => {
    const next = new URLSearchParams(searchParams);
    if (nextGenreIds.length > 0) next.set('genreId', nextGenreIds.join(','));
    else next.delete('genreId');
    next.delete('year');
    if (nextYears.length > 0) {
      next.set('years', nextYears.join(','));
      if (nextYears.length === 1) next.set('year', String(nextYears[0]));
    } else {
      next.delete('years');
    }
    setPage(1);
    setSearchParams(next);
  };

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [typeScopeKey]);

  useEffect(() => {
    const scopeChanged = prevFullScopeRef.current !== fullScopeKey;
    const typeScopeChanged = prevTypeScopeRef.current !== typeScopeKey;
    if (scopeChanged) {
      prevFullScopeRef.current = fullScopeKey;
      prevTypeScopeRef.current = typeScopeKey;
      setHasMore(true);
      setLoadError(false);
      setLoadMoreError(false);
      setLoadingMore(false);
      if (typeScopeChanged) {
        setItems([]);
        setTrendingCache([]);
      }
      if (page !== 1) {
        setPage(1);
        return;
      }
    }

    const controller = new AbortController();
    const isNextPage = page > 1;
    isFetchingRef.current = true;
    if (isNextPage) {
      setLoadingMore(true);
      setLoadMoreError(false);
    } else {
      setLoading(true);
      setLoadError(false);
    }

    const tmdbAnimeGenreIds = type === 'ANIME'
      ? Array.from(
          new Set(
            selectedGenreNames
              .map((name) => {
                const match = SEARCH_GENRES.find((s) => s.name.toLowerCase() === name.toLowerCase());
                return match?.tvGenreId ?? TV_GENRES.find((t) => t.name.toLowerCase() === name.toLowerCase())?.id ?? null;
              })
              .filter((id): id is number => id !== null && id > 0)
          )
        ).map(String)
      : selectedGenreIds;

    const fetchTmdbCategory = () =>
      apiClient.getCategory(
        {
          type,
          sort,
          genreId: tmdbAnimeGenreIds.join(','),
          years: selectedYears,
          page,
          platform,
          language,
          upcoming,
          ongoing,
          region,
          adult: store.preferences.adultFilter
        },
        controller.signal
      );

    const request = type === 'ANIME' && selectedGenreNames.length > 0 && !ongoing && !upcoming
      ? apiClient
          .getAnimeCategory(
            {
              sort,
              genres: selectedGenreNames,
              years: selectedYears,
              page
            },
            controller.signal
          )
          .then((res) => (res.items.length === 0 && page === 1 ? fetchTmdbCategory() : res))
      : fetchTmdbCategory();

    request
      .then((res) => {
        setItems((prev) => {
          const merged = mergeUniqueMediaPage(prev, res.items, page);
          setHasMore(merged.hasMore);
          return merged.items;
        });
        isFetchingRef.current = false;
        setLoading(false);
        setLoadingMore(false);
      })
      .catch((err: Error) => {
        if (err.name === 'AbortError') return;
        isFetchingRef.current = false;
        setLoading(false);
        setLoadingMore(false);
        if (isNextPage) {
          setLoadMoreError(true);
        } else {
          setLoadError(true);
        }
      });

    return () => {
      isFetchingRef.current = false;
      controller.abort();
    };
  }, [fullScopeKey, typeScopeKey, page, retryNonce]);

  const tryTriggerNextPage = useCallback(() => {
    const sentinel = loadMoreSentinelRef.current;
    if (!sentinel || isFetchingRef.current) return;
    const snap = paginationStateRef.current;
    const rect = sentinel.getBoundingClientRect();
    const viewportHeightPx = window.innerHeight || document.documentElement.clientHeight || 800;
    if (
      shouldTriggerScrollLoadMore({
        itemCount: snap.itemCount,
        isLoadingInitial: snap.loading,
        isLoadingMore: snap.loadingMore,
        hasMore: snap.hasMore,
        hasLoadMoreError: snap.loadMoreError,
        sentinelTopPx: rect.top,
        viewportHeightPx
      })
    ) {
      isFetchingRef.current = true;
      setLoadingMore(true);
      setPage((p) => p + 1);
    }
  }, []);

  useEffect(() => {
    const sentinel = loadMoreSentinelRef.current;
    if (!sentinel) return;

    const rafId = window.requestAnimationFrame(tryTriggerNextPage);

    let observer: IntersectionObserver | undefined;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            tryTriggerNextPage();
          }
        },
        { rootMargin: '640px 0px', threshold: 0 }
      );
      observer.observe(sentinel);
    }

    window.addEventListener('scroll', tryTriggerNextPage, { passive: true });
    window.addEventListener('resize', tryTriggerNextPage, { passive: true });

    return () => {
      window.cancelAnimationFrame(rafId);
      observer?.disconnect();
      window.removeEventListener('scroll', tryTriggerNextPage);
      window.removeEventListener('resize', tryTriggerNextPage);
    };
  }, [tryTriggerNextPage, items.length, loading, loadingMore, hasMore, loadMoreError, fullScopeKey]);

  const isDefaultPopular = sort === 'POPULAR' && selectedGenreIds.length === 0 && selectedYears.length === 0;
  useEffect(() => {
    if (isDefaultPopular) return;
    const controller = new AbortController();
    apiClient
      .getCategory(
        {
          type,
          sort: 'POPULAR',
          page: 1,
          platform,
          language,
          upcoming,
          ongoing,
          region,
          adult: store.preferences.adultFilter
        },
        controller.signal
      )
      .then((res) => setTrendingCache(res.items.slice(0, 20)))
      .catch(() => undefined);
    return () => controller.abort();
  }, [isDefaultPopular, type, platform, language, upcoming, ongoing, region, store.preferences.adultFilter]);

  const rawTrendingItems = isDefaultPopular ? items.slice(0, 20) : trendingCache;
  const visibleItems = useMemo(
    () => (hideCam ? items.filter((item) => !isCamQuality(item)) : items),
    [hideCam, items]
  );
  const trendingItems = useMemo(
    () => (hideCam ? rawTrendingItems.filter((item) => !isCamQuality(item)) : rawTrendingItems),
    [hideCam, rawTrendingItems]
  );
  const fanPool = trendingItems.length >= 3 ? trendingItems : visibleItems;
  const showcaseSlides = fanPool.slice(0, 6);
  const fallbackBackdropUrl = fanPool.find((i) => i.backdropUrl)?.backdropUrl || fanPool[0]?.posterUrl;
  const showcase = buildShowcaseCopy({ type, upcoming, ongoing, platform, language });
  const hasFilters = selectedGenreIds.length > 0 || selectedYears.length > 0 || Boolean(platform) || Boolean(language) || hideCam;

  return (
    <>
      <header className="category-top-bar">
        <button
          type="button"
          className="circle-icon-btn"
          aria-label="Back"
          onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/'))}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>

        <SegmentedPillTabs
          ariaLabel="Switch category"
          className="category-top-switcher"
          size="sm"
          value={type}
          onChange={(next) => updateParam('type', next)}
          options={[
            { id: 'MOVIES', label: 'Movies' },
            { id: 'SHOWS', label: 'Shows' },
            { id: 'ANIME', label: 'Anime' }
          ]}
        />

        <Link to="/search" className="circle-icon-btn" aria-label="Search">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
            <circle cx="11" cy="11" r="7" />
            <line x1="20" y1="20" x2="16.2" y2="16.2" />
          </svg>
        </Link>
      </header>

      <main className="page-container">
        <HeroCarousel
          key={`showcase-${type}`}
          className="category-showcase-card category-grid-reveal"
          ariaLabel={`${showcase.title} showcase banner`}
          dotsPlacement="compact"
          itemCount={Math.max(1, showcaseSlides.length)}
          itemBuilder={(slideIdx) => {
            const slideLen = showcaseSlides.length;
            const slideCenter = slideLen > 0 ? showcaseSlides[slideIdx % slideLen] : undefined;
            const slideLeft = slideLen > 1 ? showcaseSlides[(slideIdx + 1) % slideLen] : undefined;
            const slideRight = slideLen > 2 ? showcaseSlides[(slideIdx + 2) % slideLen] : undefined;
            const slideBackdrop = slideCenter?.backdropUrl || slideCenter?.posterUrl || fallbackBackdropUrl;

            return (
              <div
                className="category-showcase-slide"
                onClick={() => gridRef.current?.scrollIntoView({ behavior: 'smooth' })}
              >
                {slideBackdrop && (
                  <img src={slideBackdrop} alt="" aria-hidden="true" className="category-showcase-backdrop" referrerPolicy="no-referrer" />
                )}
                <div className="banner-blur-veil showcase-banner-blur" aria-hidden="true" />
                <div className="category-showcase-shade" aria-hidden="true" />

                <div className="category-showcase-inner">
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <span className="category-showcase-badge" style={{ color: showcase.accentColor }}>
                      {showcase.badge}
                    </span>
                    <h1 className="category-showcase-title">{showcase.title}</h1>
                    <p className="category-showcase-sub">{showcase.subtitle}</p>
                    <div className="category-showcase-tags">
                      <span className="showcase-tag">4K &amp; HD</span>
                      <span className="showcase-tag">Multi-Server</span>
                      <span className="showcase-tag">{items.length > 0 ? `${items.length}+ Titles` : 'Popular'}</span>
                    </div>
                  </div>

                  {slideCenter && (
                    <div className="poster-fan" onClick={(e) => e.stopPropagation()}>
                      {slideLeft && (
                        <Link to={getDetailHref(slideLeft)} state={{ mediaItem: slideLeft }} className="poster-fan-card left" title={slideLeft.title}>
                          {slideLeft.posterUrl && <img src={slideLeft.posterUrl} alt={slideLeft.title} referrerPolicy="no-referrer" />}
                        </Link>
                      )}
                      {slideRight && (
                        <Link to={getDetailHref(slideRight)} state={{ mediaItem: slideRight }} className="poster-fan-card right" title={slideRight.title}>
                          {slideRight.posterUrl && <img src={slideRight.posterUrl} alt={slideRight.title} referrerPolicy="no-referrer" />}
                        </Link>
                      )}
                      <Link to={getDetailHref(slideCenter)} state={{ mediaItem: slideCenter }} className="poster-fan-card center" title={slideCenter.title}>
                        {slideCenter.posterUrl && <img src={slideCenter.posterUrl} alt={slideCenter.title} referrerPolicy="no-referrer" />}
                      </Link>
                    </div>
                  )}
                </div>
              </div>
            );
          }}
        />

        {trendingItems.length > 0 && (
          <MediaRail
            title="Trending This Week"
            accentColor={showcase.accentColor}
            items={trendingItems}
            showRanks
          />
        )}

        <div ref={gridRef} className="category-filter-bar">
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <GlassPopoverSelect
              multiple
              ariaLabel="Filter by genre"
              labelPrefix="Genre"
              anyLabel="Any genre"
              columns={2}
              options={genrePopoverOptions}
              values={selectedGenreIds}
              onChange={(nextGenres) => applyFilters(nextGenres, selectedYears)}
            />

            <GlassPopoverSelect
              multiple
              ariaLabel="Filter by release year"
              labelPrefix="Year"
              anyLabel="Any year"
              columns={2}
              options={yearPopoverOptions}
              values={selectedYears.map(String)}
              onChange={(nextVals) =>
                applyFilters(
                  selectedGenreIds,
                  nextVals.map(Number).filter((n) => n > 0).sort((a, b) => b - a)
                )
              }
            />

            {type !== 'ANIME' && (
              <>
                <GlassPopoverSelect
                  ariaLabel="Filter by provider"
                  labelPrefix="Provider"
                  options={providerPopoverOptions}
                  value={platform}
                  onChange={(nextPlatform) => updateParam('platform', nextPlatform)}
                />

                <GlassPopoverSelect
                  ariaLabel="Filter by language"
                  labelPrefix="Language"
                  options={languagePopoverOptions}
                  value={language}
                  onChange={(nextLanguage) => updateParam('language', nextLanguage)}
                />
              </>
            )}

            {type === 'MOVIES' && (
              <button
                type="button"
                className={`pill-btn ${hideCam ? 'active' : ''}`}
                aria-pressed={hideCam}
                style={{ fontSize: '0.8rem', padding: '6px 12px' }}
                onClick={() => updateParam('hideCam', hideCam ? '' : '1')}
              >
                {hideCam ? 'CAM Hidden' : 'Hide CAM'}
              </button>
            )}

            {hasFilters && (
              <button
                type="button"
                className="see-all-link"
                style={{ color: 'var(--accent-red)', paddingLeft: 2 }}
                onClick={() => {
                  const next = new URLSearchParams(searchParams);
                  next.delete('genreId');
                  next.delete('year');
                  next.delete('years');
                  next.delete('platform');
                  next.delete('language');
                  next.delete('hideCam');
                  setPage(1);
                  setSearchParams(next);
                }}
              >
                Clear
              </button>
            )}
          </div>

          <SegmentedPillTabs
            ariaLabel="Sort category results"
            className="seg-dock-fit"
            size="sm"
            value={sort}
            onChange={(nextSort) => updateParam('sort', nextSort)}
            options={[
              { id: 'POPULAR', label: 'Popular' },
              { id: 'TOP_RATED', label: 'Top Rated' },
              { id: 'LATEST', label: 'Latest' }
            ]}
          />
        </div>

        <div
          key={`grid-${type}`}
          className="media-grid category-grid-reveal"
          style={{ opacity: loading && !loadingMore && items.length > 0 ? 0.58 : 1, transition: 'opacity 160ms ease' }}
        >
          {visibleItems.map((item) => (
            <MediaCard key={getMediaItemUniqueKey(item)} item={item} />
          ))}
        </div>

        {loading && items.length === 0 && (
          <div className="media-grid" style={{ marginTop: 14 }} aria-busy="true" aria-label="Loading titles">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="media-card" aria-hidden="true">
                <div className="media-poster-wrap skeleton-pulse" />
                <div className="media-card-body" style={{ gap: 8 }}>
                  <div className="skeleton-pulse" style={{ height: 14, width: '78%', borderRadius: 6 }} />
                  <div className="skeleton-pulse" style={{ height: 11, width: '48%', borderRadius: 6 }} />
                </div>
              </div>
            ))}
          </div>
        )}

        {!loading && items.length === 0 && (
          <div className="surface-card" style={{ padding: 20, marginTop: 16, textAlign: 'center' }}>
            <p style={{ margin: '0 0 12px', color: 'var(--text-muted)' }}>
              {loadError ? 'Failed to load titles for this selection.' : 'No titles found matching these filters.'}
            </p>
            <button
              type="button"
              className="pill-btn active"
              onClick={() => (loadError ? setRetryNonce((n) => n + 1) : applyFilters([], []))}
            >
              {loadError ? 'Retry' : 'Clear Filters'}
            </button>
          </div>
        )}

        <div ref={loadMoreSentinelRef} className="category-pagination-footer">
          {loadingMore && (
            <div className="media-grid" style={{ width: '100%' }} role="status" aria-label="Loading more titles">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="media-card" aria-hidden="true">
                  <div className="media-poster-wrap skeleton-pulse" />
                  <div className="media-card-body" style={{ gap: 8 }}>
                    <div className="skeleton-pulse" style={{ height: 14, width: '78%', borderRadius: 6 }} />
                    <div className="skeleton-pulse" style={{ height: 11, width: '48%', borderRadius: 6 }} />
                  </div>
                </div>
              ))}
            </div>
          )}
          {loadMoreError && (
            <button
              type="button"
              className="pill-btn"
              onClick={() => {
                setLoadMoreError(false);
                setRetryNonce((n) => n + 1);
              }}
            >
              Retry loading more
            </button>
          )}
        </div>
      </main>
    </>
  );
}
