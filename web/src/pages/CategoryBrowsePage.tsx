import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ANIME_GENRES,
  CONTENT_LANGUAGES,
  MOVIE_GENRES,
  STREAMING_PLATFORMS,
  TV_GENRES,
  type CategoryType,
  type MediaItem,
  type SortOption
} from '@metaserch/shared';
import { MediaCard } from '../components/MediaCard';
import { MediaRail } from '../components/MediaRail';
import { SegmentedPillTabs } from '../components/SegmentedPillTabs';
import { apiClient } from '../services/apiClient';
import { useAppStore } from '../state/store';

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

  const rawType = (searchParams.get('type')?.toUpperCase() || 'MOVIES');
  const type: CategoryType = rawType === 'SHOWS' || rawType === 'TV' ? 'SHOWS' : rawType === 'ANIME' ? 'ANIME' : 'MOVIES';
  const rawSort = (searchParams.get('sort')?.toUpperCase() || 'POPULAR');
  const sort: SortOption = rawSort === 'TOP_RATED' ? 'TOP_RATED' : rawSort === 'LATEST' ? 'LATEST' : 'POPULAR';
  const genreId = searchParams.get('genreId') || '';
  const year = Number(searchParams.get('year') || 0) || null;
  const platform = type === 'ANIME' ? '' : (searchParams.get('platform') || '');
  const language = type === 'ANIME' ? '' : (searchParams.get('language') || '');
  const region = searchParams.get('region') || store.preferences.region;
  const upcoming = searchParams.get('upcoming') === 'true';
  const ongoing = searchParams.get('ongoing') === 'true';

  const [items, setItems] = useState<MediaItem[]>([]);
  const [trendingCache, setTrendingCache] = useState<MediaItem[]>([]);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);

  const genreOptions = type === 'ANIME' ? ANIME_GENRES : type === 'SHOWS' ? TV_GENRES : MOVIE_GENRES;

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

  useEffect(() => {
    setItems([]);
    setPage(1);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [type, sort, genreId, year, platform, language, region, upcoming, ongoing]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);

    const request = type === 'ANIME' && genreOptions.some((g) => String(g.id) === genreId) && !ongoing && !upcoming
      ? apiClient.getAnimeCategory(
          {
            sort,
            genre: genreOptions.find((g) => String(g.id) === genreId)?.name,
            year,
            page
          },
          controller.signal
        )
      : apiClient.getCategory(
          {
            type,
            sort,
            genreId,
            year,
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

    request
      .then((res) => {
        setItems((prev) => (page === 1 ? res.items : [...prev, ...res.items]));
        setLoading(false);
      })
      .catch((err: Error) => {
        if (err.name === 'AbortError') return;
        setLoading(false);
      });

    return () => controller.abort();
  }, [type, sort, genreId, year, page, platform, language, region, upcoming, ongoing, store.preferences.adultFilter]);

  const isDefaultPopular = sort === 'POPULAR' && !genreId && !year;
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
      .then((res) => setTrendingCache(res.items.slice(0, 12)))
      .catch(() => undefined);
    return () => controller.abort();
  }, [isDefaultPopular, type, platform, language, upcoming, ongoing, region, store.preferences.adultFilter]);

  const trendingItems = isDefaultPopular ? items.slice(0, 12) : trendingCache;
  const fanPool = trendingItems.length >= 3 ? trendingItems : items;
  const fanCenter = fanPool[0];
  const fanLeft = fanPool[1];
  const fanRight = fanPool[2];
  const backdropUrl = fanPool.find((i) => i.backdropUrl)?.backdropUrl || fanCenter?.posterUrl;
  const showcase = buildShowcaseCopy({ type, upcoming, ongoing, platform, language });
  const revealKey = `${type}_${sort}_${genreId}_${year || ''}_${platform}_${language}_${upcoming}_${ongoing}`;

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
        <section
          key={type}
          className="category-showcase-card category-grid-reveal"
          onClick={() => gridRef.current?.scrollIntoView({ behavior: 'smooth' })}
        >
          {backdropUrl && (
            <img src={backdropUrl} alt="" aria-hidden="true" className="category-showcase-backdrop" referrerPolicy="no-referrer" />
          )}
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

            {fanCenter && (
              <div className="poster-fan" onClick={(e) => e.stopPropagation()}>
                {fanLeft && (
                  <Link to={getDetailHref(fanLeft)} state={{ mediaItem: fanLeft }} className="poster-fan-card left" title={fanLeft.title}>
                    {fanLeft.posterUrl && <img src={fanLeft.posterUrl} alt={fanLeft.title} referrerPolicy="no-referrer" />}
                  </Link>
                )}
                {fanRight && (
                  <Link to={getDetailHref(fanRight)} state={{ mediaItem: fanRight }} className="poster-fan-card right" title={fanRight.title}>
                    {fanRight.posterUrl && <img src={fanRight.posterUrl} alt={fanRight.title} referrerPolicy="no-referrer" />}
                  </Link>
                )}
                <Link to={getDetailHref(fanCenter)} state={{ mediaItem: fanCenter }} className="poster-fan-card center" title={fanCenter.title}>
                  {fanCenter.posterUrl && <img src={fanCenter.posterUrl} alt={fanCenter.title} referrerPolicy="no-referrer" />}
                </Link>
              </div>
            )}
          </div>
        </section>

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
            <select
              aria-label="Genre filter"
              value={genreId}
              onChange={(e) => updateParam('genreId', e.target.value)}
              className="pill-btn"
              style={{ fontSize: '0.8rem', padding: '6px 12px' }}
            >
              <option value="" style={{ background: '#101B2E' }}>All Genres</option>
              {genreOptions.map((g) => (
                <option key={g.id} value={String(g.id)} style={{ background: '#101B2E' }}>
                  {g.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Release year filter"
              value={year ? String(year) : ''}
              onChange={(e) => updateParam('year', e.target.value)}
              className="pill-btn"
              style={{ fontSize: '0.8rem', padding: '6px 12px' }}
            >
              <option value="" style={{ background: '#101B2E' }}>All Years</option>
              {Array.from({ length: 30 }).map((_, i) => {
                const yr = new Date().getFullYear() - i;
                return (
                  <option key={yr} value={String(yr)} style={{ background: '#101B2E' }}>
                    {yr}
                  </option>
                );
              })}
            </select>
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

        <div key={revealKey} className="media-grid category-grid-reveal">
          {items.map((item) => (
            <MediaCard key={`${item.mediaType}-${item.tmdbId || item.id}`} item={item} />
          ))}
        </div>

        {loading && (
          <div className="media-grid" style={{ marginTop: 14 }}>
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="media-poster-wrap skeleton-pulse" />
            ))}
          </div>
        )}

        {!loading && items.length > 0 && (
          <div style={{ display: 'flex', justifyContent: 'center', marginTop: 24 }}>
            <button type="button" className="pill-btn active" onClick={() => setPage((p) => p + 1)}>
              Load More
            </button>
          </div>
        )}
      </main>
    </>
  );
}
