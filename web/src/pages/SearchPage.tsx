import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  ANIME_GENRES,
  SEARCH_GENRES,
  getQualityBadge,
  type MediaItem,
  type TorrentCategory,
  type TorrentItem
} from '@metaserch/shared';
import { GlassPopoverSelect } from '../components/GlassPopoverSelect';
import { MediaCard } from '../components/MediaCard';
import { SegmentedPillTabs } from '../components/SegmentedPillTabs';
import { apiClient } from '../services/apiClient';
import {
  addRecentSearch,
  clearRecentSearches,
  isInWatchLater,
  toggleWatchLaterItem,
  useAppStore
} from '../state/store';
import { buildBrowseQueryParams, rankSearchMediaResults } from './searchHelpers';

type SearchTab = 'ALL' | 'MOVIE' | 'TV' | 'ANIME' | 'TORRENTS';
type SearchChipFilter = 'ALL' | 'HIGH_RATED' | 'RECENT' | 'RELEASED' | '4K' | 'UPCOMING';

export function SearchPage() {
  const store = useAppStore();
  const location = useLocation();
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [tab, setTab] = useState<SearchTab>('ALL');
  const [chipFilter, setChipFilter] = useState<SearchChipFilter>('ALL');
  const [sortBy, setSortBy] = useState<'POPULAR' | 'RATING' | 'LATEST'>('POPULAR');
  const [torrentCategory, setTorrentCategory] = useState<TorrentCategory>('ALL');
  const [trendingIdle, setTrendingIdle] = useState<MediaItem[]>([]);
  const [mediaResults, setMediaResults] = useState<MediaItem[]>([]);
  const [torrentResults, setTorrentResults] = useState<TorrentItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    searchInputRef.current?.focus();
    const frameId = window.requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [location.key]);

  useEffect(() => {
    apiClient
      .getDiscover({
        region: store.preferences.region,
        platform: 'NETFLIX',
        language: store.preferences.contentLanguage,
        adult: store.preferences.adultFilter
      })
      .then((res) => {
        setTrendingIdle([...res.trendingMovies.slice(0, 6), ...res.trendingTv.slice(0, 5), ...res.trendingAnime.slice(0, 5)]);
      })
      .catch(() => undefined);
  }, [store.preferences.region, store.preferences.adultFilter]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      const cleaned = query.trim();
      setDebouncedQuery(cleaned);
    }, 340);
    return () => window.clearTimeout(t);
  }, [query]);

  const commitSearchTerm = (raw: string) => {
    const cleaned = raw.trim();
    if (cleaned.length >= 2) {
      addRecentSearch(cleaned);
    }
    setDebouncedQuery(cleaned);
  };

  useEffect(() => {
    if (!debouncedQuery) {
      setMediaResults([]);
      setTorrentResults([]);
      return;
    }

    const controller = new AbortController();
    setLoading(true);

    if (tab === 'TORRENTS') {
      apiClient
        .searchTorrents(debouncedQuery, torrentCategory, controller.signal)
        .then((res) => {
          setTorrentResults(res.items);
          setLoading(false);
        })
        .catch(() => setLoading(false));
    } else if (tab === 'ANIME') {
      Promise.allSettled([
        apiClient.searchAnime(debouncedQuery, 1, controller.signal),
        apiClient.searchTmdb(debouncedQuery, 1, store.preferences.adultFilter, controller.signal)
      ]).then(([aniRes, tmdbRes]) => {
        const aniItems = aniRes.status === 'fulfilled' ? aniRes.value.items : [];
        const seenNorm = new Set(aniItems.map((i) => i.title.toLowerCase().replace(/[^a-z0-9]/g, '')));
        const tmdbAnime = (tmdbRes.status === 'fulfilled' ? tmdbRes.value.items : [])
          .filter((i) => i.mediaType === 'ANIME')
          .filter((i) => !seenNorm.has(i.title.toLowerCase().replace(/[^a-z0-9]/g, '')));
        setMediaResults([...aniItems, ...tmdbAnime]);
        setLoading(false);
      });
    } else {
      apiClient
        .searchTmdb(debouncedQuery, 1, store.preferences.adultFilter, controller.signal)
        .then((res) => {
          setMediaResults(res.items);
          setLoading(false);
        })
        .catch(() => setLoading(false));
    }

    return () => controller.abort();
  }, [debouncedQuery, tab, torrentCategory, store.preferences.adultFilter]);

  const rawMedia = debouncedQuery ? rankSearchMediaResults(mediaResults, debouncedQuery, tab === 'TORRENTS' ? 'ALL' : tab) : trendingIdle;
  const todayIso = new Date().toISOString().slice(0, 10);
  const filteredMedia = rawMedia.filter((item) => {
    if (tab !== 'ALL' && tab !== 'TORRENTS' && debouncedQuery === '' && String(item.mediaType).toUpperCase() !== tab) {
      return false;
    }
    if (chipFilter === 'HIGH_RATED') return item.voteAverage >= 7.0;
    if (chipFilter === 'UPCOMING') return Boolean(item.releaseDate && item.releaseDate > todayIso);
    if (chipFilter === 'RELEASED') return Boolean(item.releaseDate && item.releaseDate <= todayIso);
    if (chipFilter === 'RECENT') {
      if (!item.releaseDate) return false;
      const diff = (Date.now() - Date.parse(`${item.releaseDate.slice(0, 10)}T00:00:00Z`)) / 86_400_000;
      return diff >= 0 && diff <= 45;
    }
    if (chipFilter === '4K') return getQualityBadge(item) !== 'CAM';
    return true;
  });

  const displayMedia = [...filteredMedia].sort((a, b) => {
    if (sortBy === 'RATING') return b.voteAverage - a.voteAverage;
    if (sortBy === 'LATEST') return (b.releaseDate || '').localeCompare(a.releaseDate || '');
    return 0;
  });

  return (
    <main className="page-container" style={{ paddingTop: 'calc(14px + var(--safe-top))' }}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          commitSearchTerm(query);
        }}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          minHeight: 48,
          padding: '4px 14px',
          borderRadius: '999px',
          background: '#111b2e',
          border: '1px solid var(--stroke-subtle)',
          marginBottom: 12
        }}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#19C6E6" strokeWidth="2.2">
          <circle cx="11" cy="11" r="7" />
          <line x1="20" y1="20" x2="16.2" y2="16.2" />
        </svg>
        <input
          ref={searchInputRef}
          autoFocus
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={tab === 'TORRENTS' ? 'Search magnets (YTS, Nyaa, PirateBay)...' : 'Search movies, shows, anime...'}
          aria-label="Search query"
          style={{
            flex: 1,
            minWidth: 0,
            minHeight: 38,
            border: 'none',
            outline: 'none',
            background: 'transparent',
            padding: '8px 0',
            fontSize: '0.96rem'
          }}
        />
        {query && (
          <button
            type="button"
            className="circle-icon-btn"
            style={{ width: 34, height: 34, flexShrink: 0 }}
            onClick={() => {
              setQuery('');
              searchInputRef.current?.focus();
            }}
            aria-label="Clear search"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        )}
      </form>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 10 }}>
        <div className="horiz-chips-scroll" style={{ flex: 1, minWidth: 0 }}>
          <SegmentedPillTabs
            ariaLabel="Search categories"
            className="seg-dock-fit"
            size="sm"
            value={tab}
            onChange={setTab}
            options={[
              { id: 'ALL', label: 'All' },
              { id: 'MOVIE', label: 'Movies' },
              { id: 'TV', label: 'TV Shows' },
              { id: 'ANIME', label: 'Anime' },
              { id: 'TORRENTS', label: 'Torrents' }
            ]}
          />
        </div>

        <GlassPopoverSelect
          ariaLabel="Sort search results"
          value={sortBy}
          onChange={(val) => setSortBy(val as 'POPULAR' | 'RATING' | 'LATEST')}
          options={[
            { value: 'POPULAR', label: 'Popular' },
            { value: 'RATING', label: 'Top Rated' },
            { value: 'LATEST', label: 'Newest' }
          ]}
          style={{ flexShrink: 0, padding: '6px 12px', fontSize: '0.82rem' }}
        />
      </div>

      {tab !== 'TORRENTS' && (
        <div className="horiz-chips-scroll" style={{ paddingBottom: 6, marginBottom: 12 }}>
          {([
            ['HIGH_RATED', '7.0+ Rated'],
            ['RECENT', 'Recently Added'],
            ['RELEASED', 'Released'],
            ['4K', 'HD / 4K'],
            ['UPCOMING', 'Upcoming']
          ] as Array<[SearchChipFilter, string]>).map(([id, label]) => (
            <button
              key={id}
              className={`pill-btn ${chipFilter === id ? 'active' : ''}`}
              style={{ flexShrink: 0, fontSize: '0.78rem', padding: '5px 12px' }}
              onClick={() => setChipFilter((prev) => (prev === id ? 'ALL' : id))}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {tab === 'TORRENTS' && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
          {(['ALL', 'MOVIE', 'TV', 'ANIME'] as TorrentCategory[]).map((cat) => (
            <button
              key={cat}
              className={`pill-btn ${torrentCategory === cat ? 'red-active' : ''}`}
              onClick={() => setTorrentCategory(cat)}
            >
              {cat}
            </button>
          ))}
        </div>
      )}

      {!debouncedQuery && tab !== 'TORRENTS' && (
        <>
          {store.recentSearches.length > 0 && (
            <section className="rail-section" style={{ marginTop: 10 }}>
              <div className="rail-header">
                <div className="rail-title-block">
                  <span className="section-accent-bar" style={{ background: 'var(--accent-red)' }} />
                  <h2 className="rail-title">Recent Searches</h2>
                </div>
                <button className="see-all-link" style={{ color: 'var(--accent-red)' }} onClick={() => clearRecentSearches()}>
                  Clear
                </button>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {store.recentSearches.map((term) => (
                  <button
                    key={term}
                    className="pill-btn"
                    style={{ fontSize: '0.82rem' }}
                    onClick={() => setQuery(term)}
                  >
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#19C6E6" strokeWidth="2">
                      <circle cx="11" cy="11" r="7" />
                      <line x1="20" y1="20" x2="16.2" y2="16.2" />
                    </svg>
                    {term}
                  </button>
                ))}
              </div>
            </section>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10, marginTop: 18 }}>
            <Link to="/browse?type=MOVIES" className="surface-card category-quick-card" style={{ padding: '12px 14px' }}>
              <div style={{ fontWeight: 700, fontSize: '0.94rem' }}>Movies</div>
              <div style={{ fontSize: '0.76rem', color: 'var(--accent-cyan)', marginTop: 3 }}>4K &amp; 1080p</div>
            </Link>
            <Link to="/browse?type=SHOWS" className="surface-card category-quick-card" style={{ padding: '12px 14px' }}>
              <div style={{ fontWeight: 700, fontSize: '0.94rem' }}>TV Shows</div>
              <div style={{ fontSize: '0.76rem', color: 'var(--accent-cyan)', marginTop: 3 }}>Packs &amp; Ep</div>
            </Link>
            <Link to="/browse?type=ANIME" className="surface-card category-quick-card" style={{ padding: '12px 14px' }}>
              <div style={{ fontWeight: 700, fontSize: '0.94rem' }}>Anime</div>
              <div style={{ fontSize: '0.76rem', color: 'var(--accent-purple-light)', marginTop: 3 }}>Sub &amp; Dub</div>
            </Link>
          </div>

          <section className="rail-section">
            <h3 style={{ fontSize: '0.9rem', color: 'var(--text-muted)', marginBottom: 10 }}>Browse Genres</h3>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {SEARCH_GENRES.map((genre) => {
                const browseType = genre.isAnimeGenre ? 'ANIME' : genre.movieGenreId ? 'MOVIES' : 'SHOWS';
                const resolvedGenreId = genre.isAnimeGenre
                  ? ANIME_GENRES.find((a) => a.name.toLowerCase() === (genre.animeGenreName ?? genre.name).toLowerCase())?.id ?? ''
                  : (genre.movieGenreId ?? genre.tvGenreId ?? '');
                const qs = buildBrowseQueryParams({
                  type: browseType,
                  genreId: resolvedGenreId ? String(resolvedGenreId) : ''
                });
                return (
                  <Link key={genre.id} to={`/browse?${qs.toString()}`} className="pill-btn" style={{ fontSize: '0.78rem', padding: '5px 11px' }}>
                    {genre.name}
                  </Link>
                );
              })}
            </div>
          </section>
        </>
      )}

      {loading && (
        <div className="media-grid" style={{ marginTop: 18 }}>
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="media-poster-wrap skeleton-pulse" />
          ))}
        </div>
      )}

      {!loading && tab !== 'TORRENTS' && (
        <section className="rail-section">
          <div className="rail-header">
            <div className="rail-title-block">
              <span className="section-accent-bar" style={{ background: debouncedQuery ? 'var(--accent-green)' : 'var(--accent-cyan)' }} />
              <h2 className="rail-title" style={debouncedQuery ? { color: 'var(--accent-green)' } : undefined}>
                {debouncedQuery ? `${displayMedia.length} titles found` : 'Trending Right Now'}
              </h2>
            </div>
          </div>

          {displayMedia.length === 0 ? (
            <p style={{ color: 'var(--text-muted)' }}>No catalog results found for &quot;{debouncedQuery}&quot;.</p>
          ) : (
            <div key={tab} className="responsive-cards-grid search-three-col rail-reveal-stage">
              {displayMedia.map((item) => {
                const isAniListOnly = item.tmdbId <= 0 && Boolean(item.aniListId);
                const targetId = item.tmdbId > 0 ? item.tmdbId : (item.aniListId || item.id);
                const typePath = isAniListOnly ? 'anilist' : String(item.mediaType).toLowerCase();
                const saved = isInWatchLater(item);
                const quality = getQualityBadge(item) || 'HD';
                const sourceLabel = isAniListOnly ? 'ANILIST' : 'TMDB';
                const typeLabel = String(item.mediaType).toUpperCase();
                return (
                  <div key={`${item.mediaType}-${targetId}`} className="surface-card" style={{ padding: 11, display: 'flex', gap: 11, alignItems: 'center', minWidth: 0, width: '100%' }}>
                    <Link to={`/detail/${typePath}/${targetId}`} state={{ mediaItem: item }} style={{ display: 'block', width: 'clamp(84px, 22vw, 102px)', aspectRatio: '2 / 3', borderRadius: 10, overflow: 'hidden', background: 'var(--surface-secondary)', flexShrink: 0 }}>
                      {item.posterUrl && <img src={item.posterUrl} alt={item.title} referrerPolicy="no-referrer" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />}
                    </Link>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 800, fontSize: '0.96rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.title}</div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {[item.releaseDate?.slice(0, 4), typeLabel === 'ANIME' ? 'Anime' : typeLabel === 'TV' ? 'TV' : 'Movie', item.genres.slice(0, 2).join(', ')].filter(Boolean).join(' • ')}
                      </div>
                      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 7 }}>
                        <span className="badge badge-upcoming" style={{ background: 'rgba(139,92,246,0.16)', borderColor: 'rgba(139,92,246,0.45)', color: '#c4b5fd' }}>{typeLabel}</span>
                        {item.voteAverage >= 0.1 && (
                          <span className="badge badge-rating">
                            <svg width="9" height="9" viewBox="0 0 24 24" fill="#FFC83D"><polygon points="12,2 15,9 22,9.5 16.5,14 18.2,21 12,17.2 5.8,21 7.5,14 2,9.5 9,9" /></svg>
                            {item.voteAverage.toFixed(1)}
                          </span>
                        )}
                        <span className={`badge ${quality === 'CAM' ? 'badge-cam' : quality === '4K UHD' ? 'badge-4k' : 'badge-rating'}`}>{quality}</span>
                        <span className="badge badge-rating" style={{ color: 'var(--text-muted)' }}>{sourceLabel}</span>
                      </div>
                      <p style={{ margin: '7px 0 9px', fontSize: '0.77rem', color: 'var(--text-muted)', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                        {item.overview}
                      </p>
                      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.15fr) minmax(0, 1fr)', gap: 6 }}>
                        <Link
                          to={`/detail/${typePath}/${targetId}`}
                          state={{ mediaItem: item }}
                          className="pill-btn primary"
                          style={{ padding: '7px 10px', minHeight: 40 }}
                          onClick={() => {
                            if (debouncedQuery.length >= 2) addRecentSearch(debouncedQuery);
                          }}
                        >
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><polygon points="6,4 20,12 6,20" /></svg>
                          Open
                        </Link>
                        <button className={`pill-btn ${saved ? 'active' : ''}`} style={{ padding: '7px 10px', minHeight: 40 }} onClick={() => toggleWatchLaterItem(item)}>
                          {saved ? 'Saved' : 'Save'}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {!loading && tab === 'TORRENTS' && debouncedQuery && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {torrentResults.length === 0 ? (
            <p style={{ color: 'var(--text-muted)' }}>No magnet links found for &quot;{debouncedQuery}&quot;.</p>
          ) : (
            torrentResults.map((tor) => (
              <div
                key={tor.id}
                className="surface-card"
                style={{
                  padding: 14,
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12
                }}
              >
                <div style={{ flex: '1 1 280px' }}>
                  <div style={{ fontWeight: 600, marginBottom: 6 }}>{tor.title}</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    <span className="badge badge-4k">{tor.qualityTag || 'HD'}</span>
                    <span>{tor.provider}</span>
                    <span>Size: {tor.size}</span>
                    <span style={{ color: 'var(--accent-green)' }}>Seeds: {tor.seeders}</span>
                    <span>Peers: {tor.leechers}</span>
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
                  <a href={tor.magnetUri} className="pill-btn active">
                    Open Magnet
                  </a>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </main>
  );
}
