import { Router } from 'express';
import {
  CONTENT_LANGUAGES,
  MOVIE_GENRES,
  STREAMING_PLATFORMS,
  TV_GENRES,
  buildCalendarRows,
  mergeMultiYearResults,
  parseCommaSeparatedYears,
  type CalendarCategoryFilter,
  type CalendarEntry,
  type EpisodeItem,
  type MediaDetails,
  type MediaItem,
  type MediaType,
  type SeasonInfo,
  type SortOption
} from '@metaserch/shared';
import {
  buildEpisodesForFranchiseEntry,
  fetchAniListWeeklySchedule,
  mapAniListToMediaItem,
  queryAniListGraphQL,
  resolveAnimeFranchiseTimeline,
  type AniListTmdbBridge
} from './anilistRouter.js';
import { fetchResilientJson } from './resilientFetch.js';

const TMDB_BASE = 'https://api.themoviedb.org/3';
const IMAGE_BASE = 'https://image.tmdb.org/t/p/w500';
const BACKDROP_BASE = 'https://image.tmdb.org/t/p/w1280';

const GENRE_NAME_MAP = new Map<number, string>([
  ...MOVIE_GENRES.map((g) => [g.id, g.name] as const),
  ...TV_GENRES.map((g) => [g.id, g.name] as const)
]);

function getTmdbAuth(): { apiKey: string; readToken: string } {
  return {
    apiKey: (process.env.TMDB_API_KEY ?? '').trim(),
    readToken: (process.env.TMDB_READ_TOKEN ?? '').trim()
  };
}

interface TmdbRawResult {
  id: number;
  media_type?: string;
  title?: string;
  name?: string;
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  release_date?: string;
  first_air_date?: string;
  vote_average?: number;
  vote_count?: number;
  popularity?: number;
  genre_ids?: number[];
  genres?: Array<{ id: number; name: string }>;
  original_language?: string;
  origin_country?: string[];
  status?: string;
  last_episode_to_air?: { air_date?: string } | null;
  next_episode_to_air?: { air_date?: string; season_number?: number; episode_number?: number; name?: string } | null;
  adult?: boolean;
}

export function mapTmdbToMediaItem(
  raw: TmdbRawResult,
  fallbackType: MediaType = 'MOVIE',
  opts: { isOtt?: boolean; isOngoing?: boolean } = {}
): MediaItem {
  const rawType = raw.media_type?.toLowerCase();
  const isTv = rawType === 'tv' || (!rawType && (fallbackType === 'TV' || Boolean(raw.first_air_date && !raw.release_date)));
  const genreNames = raw.genres?.map((g) => g.name)
    ?? (raw.genre_ids ?? []).map((id) => GENRE_NAME_MAP.get(id)).filter((x): x is string => Boolean(x));

  const isAnime = isTv && genreNames.includes('Animation') && raw.original_language === 'ja';
  const mediaType: MediaType = isAnime ? 'ANIME' : isTv ? 'TV' : 'MOVIE';

  return {
    id: raw.id,
    tmdbId: raw.id,
    title: raw.title ?? raw.name ?? 'Untitled',
    overview: raw.overview ?? '',
    posterUrl: raw.poster_path ? `${IMAGE_BASE}${raw.poster_path}` : '',
    backdropUrl: raw.backdrop_path ? `${BACKDROP_BASE}${raw.backdrop_path}` : raw.poster_path ? `${IMAGE_BASE}${raw.poster_path}` : '',
    releaseDate: raw.release_date ?? raw.first_air_date ?? '',
    voteAverage: Number((raw.vote_average ?? 0).toFixed(1)),
    voteCount: raw.vote_count ?? 0,
    mediaType,
    genres: genreNames,
    popularity: raw.popularity ?? 0,
    originalLanguage: raw.original_language,
    originCountry: raw.origin_country,
    isOngoing: opts.isOngoing ?? (
      raw.status === 'Returning Series' &&
      (Boolean(raw.next_episode_to_air?.air_date) || Boolean(raw.last_episode_to_air?.air_date))
    ),
    nextEpisodeAirDate: raw.next_episode_to_air?.air_date,
    latestEpisodeAirDate: raw.last_episode_to_air?.air_date,
    status: raw.status,
    isOtt: opts.isOtt,
    isCachedOtt: opts.isOtt
  };
}

export async function tmdbGet<T = unknown>(pathWithQuery: string, cacheTtlMs: number = 15 * 60 * 1000): Promise<T | null> {
  const { apiKey, readToken } = getTmdbAuth();
  if (!apiKey && !readToken) {
    throw new Error('TMDB_API_KEY or TMDB_READ_TOKEN is not configured in server/.env');
  }
  const urlObj = new URL(`${TMDB_BASE}${pathWithQuery}`);
  const headers: Record<string, string> = {
    accept: 'application/json',
    'user-agent': 'MetaStream-Web/1.0'
  };
  if (readToken.startsWith('ey')) {
    headers.authorization = `Bearer ${readToken}`;
  } else if (apiKey.startsWith('ey')) {
    headers.authorization = `Bearer ${apiKey}`;
  } else if (apiKey) {
    urlObj.searchParams.set('api_key', apiKey);
  }
  return fetchResilientJson<T>(urlObj.toString(), { headers, cacheTtlMs });
}

async function fetchTmdbList(
  pathWithQuery: string,
  fallbackType: MediaType,
  opts: { isOtt?: boolean; isOngoing?: boolean; includeAdult?: boolean } = {}
): Promise<MediaItem[]> {
  const data = await tmdbGet<{ results?: TmdbRawResult[] }>(pathWithQuery);
  return (data?.results ?? [])
    .filter((item) => opts.includeAdult || !item.adult)
    .filter((item) => item.media_type !== 'person')
    .filter((item) => Boolean(item.poster_path))
    .map((item) => mapTmdbToMediaItem(item, fallbackType, opts));
}

function buildOngoingWindow(): { airStart: string; airEnd: string } {
  const now = Date.now();
  const dayMs = 86_400_000;
  return {
    airStart: new Date(now - 2 * dayMs).toISOString().slice(0, 10),
    airEnd: new Date(now + 10 * dayMs).toISOString().slice(0, 10)
  };
}

function tomorrowIso(): string {
  return new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
}

export function createTmdbBridge(): AniListTmdbBridge {
  const fetchSeasonEps = async (tmdbId: number, seasonNum: number): Promise<EpisodeItem[]> => {
    const data = await tmdbGet<{
      episodes?: Array<{
        id: number;
        season_number: number;
        episode_number: number;
        name?: string;
        overview?: string;
        still_path?: string | null;
        air_date?: string;
        runtime?: number;
      }>;
    }>(`/tv/${tmdbId}/season/${seasonNum}?language=en-US`);
    return (data?.episodes ?? []).map((ep) => ({
      id: ep.id,
      seasonNumber: ep.season_number,
      episodeNumber: ep.episode_number,
      name: ep.name ?? `Episode ${ep.episode_number}`,
      overview: ep.overview ?? '',
      stillUrl: ep.still_path ? `${IMAGE_BASE}${ep.still_path}` : '',
      airDate: ep.air_date ?? '',
      runtime: ep.runtime ?? 0
    }));
  };

  return {
    async findBestTmdbTvShow(title: string, releaseDate?: string) {
      const clean = title.trim();
      if (!clean) return null;
      const searchData = await tmdbGet<{ results?: TmdbRawResult[] }>(
        `/search/tv?language=en-US&query=${encodeURIComponent(clean)}&page=1`
      );
      const normClean = clean.toLowerCase().replace(/[^a-z0-9]/g, '');
      const targetYear = Number((releaseDate ?? '').slice(0, 4)) || 0;
      const candidate = (searchData?.results ?? [])
        .map((r) => {
          const n = (r.name ?? r.title ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
          const y = Number((r.first_air_date ?? '').slice(0, 4)) || 0;
          let score = n === normClean ? 100 : n.includes(normClean) || normClean.includes(n) ? 45 : -20;
          if (targetYear > 0 && y > 0) score += Math.abs(y - targetYear) <= 1 ? 40 : -20;
          return { r, score };
        })
        .sort((a, b) => b.score - a.score)[0];
      if (!candidate || candidate.score < 20) return null;

      const tmdbId = candidate.r.id;
      const rawDetail = await tmdbGet<TmdbRawResult & {
        seasons?: Array<{ id: number; season_number: number; name: string; episode_count: number; air_date?: string; poster_path?: string | null }>;
        credits?: { cast?: Array<{ id: number; name: string; character?: string; profile_path?: string | null }> };
        recommendations?: { results?: TmdbRawResult[] };
        images?: { logos?: Array<{ file_path?: string; iso_639_1?: string | null }> };
        videos?: { results?: Array<{ key?: string; site?: string; type?: string }> };
      }>(`/tv/${tmdbId}?language=en-US&append_to_response=credits,recommendations,images,videos`);
      if (!rawDetail) return null;
      const enLogo = rawDetail.images?.logos?.find((l) => l.iso_639_1 === 'en') ?? rawDetail.images?.logos?.[0];
      const trailer = rawDetail.videos?.results?.find((v) => v.site === 'YouTube' && v.type === 'Trailer')
        ?? rawDetail.videos?.results?.find((v) => v.site === 'YouTube');
      return {
        tmdbId,
        seasons: (rawDetail.seasons ?? []).map((s) => ({
          id: s.id,
          seasonNumber: s.season_number,
          name: s.name,
          episodeCount: s.episode_count,
          airDate: s.air_date ?? '',
          posterUrl: s.poster_path ? `${IMAGE_BASE}${s.poster_path}` : ''
        })),
        cast: (rawDetail.credits?.cast ?? []).slice(0, 20).map((c) => ({
          id: c.id,
          name: c.name,
          character: c.character ?? 'Cast',
          profileUrl: c.profile_path ? `${IMAGE_BASE}${c.profile_path}` : ''
        })),
        recommendations: (rawDetail.recommendations?.results ?? []).slice(0, 12).map((r) => mapTmdbToMediaItem(r, 'TV')),
        logoUrl: enLogo?.file_path ? `${IMAGE_BASE}${enLogo.file_path}` : undefined,
        trailerUrl: trailer?.key ? `https://www.youtube.com/watch?v=${trailer.key}` : undefined
      };
    },
    async getFlattenedRegularEpisodes(tmdbId: number, seasonNumbers: number[]) {
      const nums = seasonNumbers.filter((n) => n >= 1).sort((a, b) => a - b);
      const targets = nums.length > 0 ? nums : [1];
      const batches = await Promise.all(targets.map((s) => fetchSeasonEps(tmdbId, s)));
      return batches.flat();
    },
    async getSpecialEpisodes(tmdbId: number) {
      return fetchSeasonEps(tmdbId, 0);
    }
  };
}

export function createTmdbRouter(): Router {
  const router = Router();

  router.get('/discover', async (req, res) => {
    try {
      const region = String(req.query.region ?? 'IN').toUpperCase();
      const platformId = String(req.query.platform ?? 'NETFLIX').toUpperCase();
      const langId = String(req.query.language ?? 'HINDI').toUpperCase();
      const includeAdult = req.query.adult === 'true';
      const platform = STREAMING_PLATFORMS.find((p) => p.id === platformId) ?? STREAMING_PLATFORMS[0]!;
      const language = CONTENT_LANGUAGES.find((l) => l.id === langId) ?? CONTENT_LANGUAGES[1]!;
      const { airStart, airEnd } = buildOngoingWindow();
      const tomorrow = tomorrowIso();

      const settled = await Promise.allSettled([
        fetchTmdbList('/trending/movie/week?language=en-US', 'MOVIE', { includeAdult }),
        fetchTmdbList('/trending/tv/week?language=en-US', 'TV', { includeAdult }),
        queryAniListGraphQL<{ Page?: { media?: Array<Parameters<typeof mapAniListToMediaItem>[0]> } }>(
          `query { Page(page: 1, perPage: 20) { media(type: ANIME, isAdult: false, sort: [TRENDING_DESC, POPULARITY_DESC]) { id idMal title { romaji english userPreferred } coverImage { extraLarge large } bannerImage averageScore meanScore episodes status genres popularity startDate { year month day } description(asHtml: false) } } }`,
          {}
        ).catch(() => null),
        fetchTmdbList('/movie/top_rated?language=en-US&page=1', 'MOVIE', { includeAdult }),
        fetchTmdbList('/tv/top_rated?language=en-US&page=1', 'TV', { includeAdult }),
        fetchTmdbList(
          `/discover/tv?language=en-US&air_date.gte=${airStart}&air_date.lte=${airEnd}&with_status=0&without_genres=16&sort_by=popularity.desc`,
          'TV',
          { isOngoing: true, includeAdult }
        ),
        fetchTmdbList(
          `/discover/tv?with_genres=16&with_original_language=ja&language=en-US&air_date.gte=${airStart}&air_date.lte=${airEnd}&with_status=0&sort_by=popularity.desc`,
          'ANIME',
          { isOngoing: true, includeAdult }
        ),
        fetchTmdbList(
          `/discover/movie?language=en-US&primary_release_date.gte=${tomorrow}&region=${encodeURIComponent(region)}&sort_by=popularity.desc`,
          'MOVIE',
          { includeAdult }
        ),
        fetchTmdbList(
          `/discover/tv?language=en-US&first_air_date.gte=${tomorrow}&without_genres=16&sort_by=popularity.desc`,
          'TV',
          { includeAdult }
        ),
        fetchTmdbList(
          `/discover/tv?with_genres=16&with_original_language=ja&language=en-US&first_air_date.gte=${tomorrow}&sort_by=popularity.desc`,
          'ANIME',
          { includeAdult }
        ),
        fetchTmdbList(
          `/discover/movie?with_watch_providers=${platform.tmdbProviderId}&watch_region=US&sort_by=popularity.desc`,
          'MOVIE',
          { isOtt: true, includeAdult }
        ),
        fetchTmdbList(
          `/discover/tv?with_watch_providers=${platform.tmdbProviderId}&watch_region=US&sort_by=popularity.desc`,
          'TV',
          { isOtt: true, includeAdult }
        ),
        language.isoCode
          ? fetchTmdbList(`/discover/movie?with_original_language=${language.isoCode}&sort_by=popularity.desc&page=1`, 'MOVIE', { includeAdult })
          : Promise.resolve([]),
        language.isoCode
          ? fetchTmdbList(`/discover/tv?with_original_language=${language.isoCode}&sort_by=popularity.desc&page=1`, 'TV', { includeAdult })
          : Promise.resolve([])
      ]);

      const takeArr = <T,>(idx: number): T[] => {
        const out = settled[idx];
        return out && out.status === 'fulfilled' && Array.isArray(out.value) ? (out.value as T[]) : [];
      };
      const topMovies = takeArr<MediaItem>(3);
      const topTv = takeArr<MediaItem>(4);
      const ongoingTv = takeArr<MediaItem>(5);
      const ongoingAnime = takeArr<MediaItem>(6);
      const ongoingTmdbIds = new Set(
        [...ongoingTv, ...ongoingAnime].map((x) => x.tmdbId).filter((id) => id > 0)
      );
      const stampOngoing = (arr: MediaItem[]): MediaItem[] =>
        arr.map((item) => (item.tmdbId > 0 && ongoingTmdbIds.has(item.tmdbId) ? { ...item, isOngoing: true } : item));
      const trendingMovies = takeArr<MediaItem>(0);
      const trendingTv = stampOngoing(takeArr<MediaItem>(1));
      const aniRes = settled[2];
      const trendingAnime = aniRes && aniRes.status === 'fulfilled' && aniRes.value?.Page?.media
        ? stampOngoing(aniRes.value.Page.media.map(mapAniListToMediaItem))
        : [];
      const stampedTopTv = stampOngoing(topTv);
      const upcomingMovies = takeArr<MediaItem>(7);
      const upcomingTv = takeArr<MediaItem>(8);
      const upcomingAnime = takeArr<MediaItem>(9);
      const platformMovies = takeArr<MediaItem>(10);
      const platformTv = stampOngoing(takeArr<MediaItem>(11));
      const langMovies = takeArr<MediaItem>(12);
      const langTv = stampOngoing(takeArr<MediaItem>(13));

      const rawHero = [...trendingMovies.slice(0, 4), ...trendingTv.slice(0, 3), ...trendingAnime.slice(0, 2)].filter((x) => Boolean(x.backdropUrl));
      const heroItems = await Promise.all(
        rawHero.map(async (item) => {
          if (item.tmdbId <= 0 || item.logoUrl) return item;
          try {
            const pType = String(item.mediaType).toUpperCase() === 'MOVIE' ? 'movie' : 'tv';
            const imgs = await tmdbGet<{ logos?: Array<{ file_path?: string; iso_639_1?: string | null }> }>(
              `/${pType}/${item.tmdbId}/images?include_image_language=en,null`,
              60 * 60 * 1000
            );
            const logo = imgs?.logos?.find((l) => l.iso_639_1 === 'en') ?? imgs?.logos?.[0];
            return logo?.file_path ? { ...item, logoUrl: `${IMAGE_BASE}${logo.file_path}` } : item;
          } catch {
            return item;
          }
        })
      );

      res.json({
        heroItems,
        trendingMovies,
        trendingTv,
        trendingAnime,
        topMovies,
        topTv: stampedTopTv,
        ongoingTv,
        ongoingAnime,
        upcomingMovies,
        upcomingTv,
        upcomingAnime,
        platformMovies,
        platformTv,
        langMovies,
        langTv,
        region,
        platformId: platform.id,
        languageId: language.id
      });
    } catch (err) {
      res.status(503).json({ error: (err as Error).message });
    }
  });

  router.get('/search', async (req, res) => {
    try {
      const q = String(req.query.q ?? '').trim();
      const page = Math.max(1, Number(req.query.page ?? 1));
      const includeAdult = req.query.adult === 'true';
      if (!q) {
        res.json({ items: [] });
        return;
      }
      const items = await fetchTmdbList(
        `/search/multi?query=${encodeURIComponent(q)}&language=en-US&page=${page}&include_adult=${includeAdult}`,
        'MOVIE',
        { includeAdult }
      );
      res.json({ items });
    } catch (err) {
      res.status(503).json({ error: (err as Error).message, items: [] });
    }
  });

  router.get('/category', async (req, res) => {
    try {
      const type = String(req.query.type ?? 'MOVIES').toUpperCase();
      const rawSort = String(req.query.sort ?? 'POPULAR').toUpperCase();
      const sort: SortOption = rawSort === 'TOP_RATED' ? 'TOP_RATED' : rawSort === 'LATEST' ? 'LATEST' : 'POPULAR';
      const genreIds = String(req.query.genreId ?? '')
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n > 0);
      const yearsList = parseCommaSeparatedYears(req.query.year, req.query.years);
      const page = Math.max(1, Number(req.query.page ?? 1));
      const platformId = String(req.query.platform ?? '').trim().toUpperCase();
      const languageId = String(req.query.language ?? '').trim().toUpperCase();
      const isUpcoming = req.query.upcoming === 'true';
      const isOngoing = req.query.ongoing === 'true';
      const region = String(req.query.region ?? '').trim().toUpperCase();
      const includeAdult = req.query.adult === 'true';

      const today = new Date().toISOString().slice(0, 10);
      const tomorrow = tomorrowIso();
      const { airStart, airEnd } = buildOngoingWindow();
      const platform = STREAMING_PLATFORMS.find((p) => p.id === platformId);
      const language = CONTENT_LANGUAGES.find((l) => l.id === languageId && l.isoCode);

      const platformQuery = platform ? `&with_watch_providers=${platform.tmdbProviderId}&watch_region=US` : '';
      const langQuery = language ? `&with_original_language=${language.isoCode}` : '';

      let fallbackType: MediaType = 'MOVIE';
      const buildPath = (year: number | null): string => {
        const hasFilter = Boolean(genreIds.length > 0 || year || platform || language || isUpcoming || isOngoing);
        if (type === 'SHOWS' || type === 'TV') {
          fallbackType = 'TV';
          const sortQ = sort === 'TOP_RATED'
            ? `sort_by=vote_average.desc&vote_count.gte=${hasFilter ? 15 : 80}`
            : sort === 'LATEST'
              ? (isUpcoming ? 'sort_by=first_air_date.asc' : 'sort_by=first_air_date.desc')
              : 'sort_by=popularity.desc';
          const dateQ = isOngoing
            ? `&air_date.gte=${airStart}&air_date.lte=${airEnd}&with_status=0${genreIds.length > 0 ? '' : '&without_genres=16'}`
            : isUpcoming
              ? `&first_air_date.gte=${tomorrow}`
              : sort === 'LATEST'
                ? `&first_air_date.lte=${today}&vote_count.gte=10`
                : '';
          const gQ = genreIds.length > 0 ? `&with_genres=${genreIds.join(',')}` : '';
          const yQ = year ? `&first_air_date_year=${year}` : '';
          return `/discover/tv?language=en-US&${sortQ}${dateQ}&page=${page}${gQ}${yQ}${platformQuery}${langQuery}`;
        }
        if (type === 'ANIME') {
          fallbackType = 'ANIME';
          const sortQ = sort === 'TOP_RATED'
            ? `sort_by=vote_average.desc&vote_count.gte=${hasFilter ? 15 : 50}`
            : sort === 'LATEST'
              ? (isUpcoming ? 'sort_by=first_air_date.asc' : 'sort_by=first_air_date.desc')
              : 'sort_by=popularity.desc';
          const dateQ = isOngoing
            ? `&air_date.gte=${airStart}&air_date.lte=${airEnd}&with_status=0`
            : isUpcoming
              ? `&first_air_date.gte=${tomorrow}`
              : sort === 'LATEST'
                ? `&first_air_date.lte=${today}`
                : '';
          const gQ = Array.from(new Set([16, ...genreIds])).join(',');
          const yQ = year ? `&first_air_date_year=${year}` : '';
          return `/discover/tv?with_original_language=ja&language=en-US&with_genres=${gQ}&${sortQ}${dateQ}&page=${page}${yQ}`;
        }
        const sortQ = sort === 'TOP_RATED'
          ? `sort_by=vote_average.desc&vote_count.gte=${hasFilter ? 20 : 150}`
          : sort === 'LATEST'
            ? (isUpcoming ? 'sort_by=primary_release_date.asc' : 'sort_by=primary_release_date.desc')
            : 'sort_by=popularity.desc';
        const dateQ = isUpcoming
          ? `&primary_release_date.gte=${tomorrow}${region ? `&region=${region}` : ''}`
          : sort === 'LATEST'
            ? `&primary_release_date.lte=${today}&vote_count.gte=10`
            : '';
        const gQ = genreIds.length > 0 ? `&with_genres=${genreIds.join(',')}` : '';
        const yQ = year ? `&primary_release_year=${year}` : '';
        return `/discover/movie?language=en-US&${sortQ}${dateQ}&page=${page}${gQ}${yQ}${platformQuery}${langQuery}`;
      };

      const items = yearsList.length <= 1
        ? await fetchTmdbList(buildPath(yearsList[0] ?? null), fallbackType, { isOtt: Boolean(platform), isOngoing, includeAdult })
        : mergeMultiYearResults(
            await Promise.all(
              yearsList.map((yr) =>
                fetchTmdbList(buildPath(yr), fallbackType, { isOtt: Boolean(platform), isOngoing, includeAdult }).catch(() => [])
              )
            ),
            sort
          );
      res.json({ items, page });
    } catch (err) {
      res.status(503).json({ error: (err as Error).message, items: [] });
    }
  });

  router.get('/detail/:type/:id', async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid TMDB ID' });
        return;
      }
      const typeParam = String(req.params.type).toUpperCase();
      const isTv = typeParam === 'TV' || typeParam === 'ANIME' || typeParam === 'SHOWS';
      const pathType = isTv ? 'tv' : 'movie';

      interface TmdbDetailPayload extends TmdbRawResult {
        runtime?: number;
        tagline?: string;
        number_of_seasons?: number;
        number_of_episodes?: number;
        seasons?: Array<{
          id: number;
          season_number: number;
          name: string;
          episode_count: number;
          air_date?: string;
          poster_path?: string | null;
        }>;
        credits?: {
          cast?: Array<{ id: number; name: string; character?: string; profile_path?: string | null }>;
        };
        recommendations?: { results?: TmdbRawResult[] };
        similar?: { results?: TmdbRawResult[] };
        external_ids?: { imdb_id?: string | null };
        images?: { logos?: Array<{ file_path?: string; iso_639_1?: string | null }> };
        videos?: { results?: Array<{ key?: string; site?: string; type?: string }> };
      }

      const data = await tmdbGet<TmdbDetailPayload>(
        `/${pathType}/${id}?language=en-US&append_to_response=credits,recommendations,similar,external_ids,images,videos`
      );
      if (!data) {
        res.status(404).json({ error: 'Media not found' });
        return;
      }

      const base = mapTmdbToMediaItem(data, isTv ? 'TV' : 'MOVIE');
      const enLogo = data.images?.logos?.find((l) => l.iso_639_1 === 'en') ?? data.images?.logos?.[0];
      const trailer = data.videos?.results?.find((v) => v.site === 'YouTube' && v.type === 'Trailer')
        ?? data.videos?.results?.find((v) => v.site === 'YouTube');

      const rawSeasons: SeasonInfo[] = (data.seasons ?? []).map((s) => ({
        id: s.id,
        seasonNumber: s.season_number,
        name: s.name,
        episodeCount: s.episode_count,
        airDate: s.air_date ?? '',
        posterUrl: s.poster_path ? `${IMAGE_BASE}${s.poster_path}` : base.posterUrl
      }));

      let finalSeasons = rawSeasons;
      let resolvedAniId = base.aniListId;
      if (base.mediaType === 'ANIME') {
        const tmdbBridge = createTmdbBridge();
        const aniTimeline = await resolveAnimeFranchiseTimeline({
          title: base.title,
          aniListId: 0,
          releaseDate: base.releaseDate,
          tmdbSeasons: rawSeasons
        });
        if (aniTimeline.length > 0) {
          resolvedAniId = aniTimeline[0]!.aniListId;
          const firstReal = aniTimeline.find((s) => s.seasonNumber >= 1) ?? aniTimeline[0]!;
          const firstEps = await buildEpisodesForFranchiseEntry({
            timeline: aniTimeline,
            entry: firstReal,
            tmdbId: id,
            tmdbSeasons: rawSeasons,
            fallbackBackdrop: base.backdropUrl || base.posterUrl,
            tmdbBridge
          });
          finalSeasons = aniTimeline.map((s) => (s.seasonNumber === firstReal.seasonNumber ? { ...s, episodes: firstEps } : s));
        }
      }

      const details: MediaDetails = {
        ...base,
        aniListId: resolvedAniId,
        imdbId: data.external_ids?.imdb_id ?? undefined,
        logoUrl: enLogo?.file_path ? `${IMAGE_BASE}${enLogo.file_path}` : undefined,
        runtime: data.runtime ?? 0,
        tagline: data.tagline,
        numberOfSeasons: finalSeasons.length || (data.number_of_seasons ?? (isTv ? 1 : 0)),
        numberOfEpisodes: finalSeasons.reduce((acc, s) => acc + Math.max(0, s.episodeCount), 0) || (data.number_of_episodes ?? 0),
        seasons: finalSeasons,
        cast: (data.credits?.cast ?? []).slice(0, 20).map((c) => ({
          id: c.id,
          name: c.name,
          character: c.character ?? 'Cast',
          profileUrl: c.profile_path ? `${IMAGE_BASE}${c.profile_path}` : ''
        })),
        recommendations: (data.recommendations?.results ?? []).slice(0, 16).map((r) => mapTmdbToMediaItem(r, base.mediaType)),
        similar: (data.similar?.results ?? []).slice(0, 16).map((r) => mapTmdbToMediaItem(r, base.mediaType)),
        trailerUrl: trailer?.key ? `https://www.youtube.com/watch?v=${trailer.key}` : undefined
      };
      res.json(details);
    } catch (err) {
      res.status(503).json({ error: (err as Error).message });
    }
  });

  router.get('/season/:id/:season', async (req, res) => {
    try {
      const id = Number(req.params.id);
      const season = Number(req.params.season);
      if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(season) || season < 0) {
        res.status(400).json({ error: 'Invalid season parameters' });
        return;
      }
      const data = await tmdbGet<{
        episodes?: Array<{
          id: number;
          season_number: number;
          episode_number: number;
          name?: string;
          overview?: string;
          still_path?: string | null;
          air_date?: string;
          runtime?: number;
        }>;
      }>(`/tv/${id}/season/${season}?language=en-US`);
      res.json({
        episodes: (data?.episodes ?? []).map((ep) => ({
          id: ep.id,
          seasonNumber: ep.season_number,
          episodeNumber: ep.episode_number,
          name: ep.name ?? `Episode ${ep.episode_number}`,
          overview: ep.overview ?? '',
          stillUrl: ep.still_path ? `${IMAGE_BASE}${ep.still_path}` : '',
          airDate: ep.air_date ?? '',
          runtime: ep.runtime ?? 0
        }))
      });
    } catch (err) {
      res.status(503).json({ error: (err as Error).message, episodes: [] });
    }
  });

  router.get('/calendar', async (req, res) => {
    try {
      const region = String(req.query.region ?? 'IN').toUpperCase();
      const filter = String(req.query.filter ?? 'ALL').toUpperCase() as CalendarCategoryFilter;
      const todayIso = new Date().toISOString().slice(0, 10);
      const todayMs = Date.parse(`${todayIso}T00:00:00Z`);
      const windowEndIso = new Date(todayMs + 7 * 86_400_000).toISOString().slice(0, 10);
      const movieEndIso = new Date(todayMs + 14 * 86_400_000).toISOString().slice(0, 10);

      const startEpoch = Math.floor(todayMs / 1000);
      const endEpoch = startEpoch + 8 * 86_400;

      const [animeRes, airingTodayRes, upcomingMoviesRes] = await Promise.allSettled([
        fetchAniListWeeklySchedule(startEpoch, endEpoch),
        fetchTmdbList('/tv/airing_today?language=en-US&page=1', 'TV'),
        fetchTmdbList(
          `/discover/movie?language=en-US&primary_release_date.gte=${todayIso}&region=${encodeURIComponent(region)}&sort_by=popularity.desc`,
          'MOVIE'
        )
      ]);

      const entries: CalendarEntry[] = [];
      const seenIds = new Set<string>();

      if (animeRes.status === 'fulfilled') {
        for (const s of animeRes.value) {
          const dt = new Date(s.airingAtEpochSec * 1000);
          const airDate = dt.toISOString().slice(0, 10);
          if (airDate < todayIso || airDate > windowEndIso) continue;
          const timeLabel = dt.toISOString().slice(11, 16);
          const id = `anilist_${s.media.aniListId ?? s.media.id}_e${s.episode}_${airDate}`;
          if (seenIds.has(id)) continue;
          seenIds.add(id);
          entries.push({
            id,
            title: s.media.title,
            mediaItem: s.media,
            airDate,
            timeLabel,
            episodeLabel: `Ep ${s.episode}`,
            category: 'ANIME',
            seasonNumber: 1,
            episodeNumber: s.episode
          });
        }
      }

      if (airingTodayRes.status === 'fulfilled') {
        for (const show of airingTodayRes.value.slice(0, 15)) {
          const id = `tv_${show.tmdbId}_${todayIso}`;
          if (seenIds.has(id)) continue;
          seenIds.add(id);
          entries.push({
            id,
            title: show.title,
            mediaItem: show,
            airDate: todayIso,
            timeLabel: 'TV',
            episodeLabel: 'Airing Today',
            category: show.mediaType === 'ANIME' ? 'ANIME' : 'TV',
            seasonNumber: 1,
            episodeNumber: 1
          });
        }
      }

      if (upcomingMoviesRes.status === 'fulfilled') {
        for (const movie of upcomingMoviesRes.value) {
          if (!movie.releaseDate || movie.releaseDate < todayIso || movie.releaseDate > movieEndIso) continue;
          const id = `movie_${movie.tmdbId}_${movie.releaseDate}`;
          if (seenIds.has(id)) continue;
          seenIds.add(id);
          entries.push({
            id,
            title: movie.title,
            mediaItem: movie,
            airDate: movie.releaseDate,
            timeLabel: 'Premiere',
            episodeLabel: 'Movie Release',
            category: 'MOVIES',
            seasonNumber: 0,
            episodeNumber: 0
          });
        }
      }

      const rows = buildCalendarRows(entries, filter, todayIso);
      res.json({ entries, rows, todayIso });
    } catch (err) {
      res.status(503).json({ error: (err as Error).message, entries: [], rows: [] });
    }
  });

  return router;
}
