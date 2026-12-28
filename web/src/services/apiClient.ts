import type {
  CalendarCategoryFilter,
  CalendarEntry,
  CalendarRow,
  CategoryType,
  EpisodeItem,
  MediaDetails,
  MediaItem,
  SkipInterval,
  SortOption,
  StreamResolutionResponse,
  SubtitleTrack,
  TorrentCategory,
  TorrentItem
} from '@metaserch/shared';

export interface DiscoverPayload {
  heroItems: MediaItem[];
  trendingMovies: MediaItem[];
  trendingTv: MediaItem[];
  trendingAnime: MediaItem[];
  topMovies: MediaItem[];
  topTv: MediaItem[];
  ongoingTv: MediaItem[];
  ongoingAnime: MediaItem[];
  upcomingMovies: MediaItem[];
  upcomingTv: MediaItem[];
  upcomingAnime: MediaItem[];
  platformMovies: MediaItem[];
  platformTv: MediaItem[];
  langMovies: MediaItem[];
  langTv: MediaItem[];
  region: string;
  platformId: string;
  languageId: string;
}

async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, {
    signal,
    headers: { accept: 'application/json' }
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: `HTTP ${res.status}` })) as { error?: string };
    throw new Error(body.error || `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

export const apiClient = {
  getDiscover(params: { region: string; platform: string; language: string; adult?: boolean }, signal?: AbortSignal) {
    const qs = new URLSearchParams({
      region: params.region,
      platform: params.platform,
      language: params.language,
      adult: String(Boolean(params.adult))
    });
    return fetchJson<DiscoverPayload>(`/api/tmdb/discover?${qs.toString()}`, signal);
  },

  searchTmdb(q: string, page: number = 1, adult: boolean = false, signal?: AbortSignal) {
    const qs = new URLSearchParams({ q, page: String(page), adult: String(adult) });
    return fetchJson<{ items: MediaItem[] }>(`/api/tmdb/search?${qs.toString()}`, signal);
  },

  searchAnime(q: string, page: number = 1, signal?: AbortSignal) {
    const qs = new URLSearchParams({ q, page: String(page) });
    return fetchJson<{ items: MediaItem[] }>(`/api/anilist/search?${qs.toString()}`, signal);
  },

  getCategory(
    params: {
      type: CategoryType;
      sort?: SortOption;
      genreId?: string;
      year?: number | null;
      years?: number[];
      page?: number;
      platform?: string;
      language?: string;
      upcoming?: boolean;
      ongoing?: boolean;
      region?: string;
      adult?: boolean;
    },
    signal?: AbortSignal
  ) {
    const qs = new URLSearchParams({
      type: params.type,
      sort: params.sort ?? 'POPULAR',
      page: String(params.page ?? 1),
      adult: String(Boolean(params.adult))
    });
    if (params.genreId) qs.set('genreId', params.genreId);
    if (params.years && params.years.length > 0) {
      qs.set('years', params.years.join(','));
      if (params.years.length === 1) qs.set('year', String(params.years[0]));
    } else if (params.year) {
      qs.set('year', String(params.year));
    }
    if (params.platform) qs.set('platform', params.platform);
    if (params.language) qs.set('language', params.language);
    if (params.upcoming) qs.set('upcoming', 'true');
    if (params.ongoing) qs.set('ongoing', 'true');
    if (params.region) qs.set('region', params.region);
    return fetchJson<{ items: MediaItem[]; page: number }>(`/api/tmdb/category?${qs.toString()}`, signal);
  },

  getAnimeCategory(
    params: { sort?: SortOption; genre?: string; genres?: string[]; year?: number | null; years?: number[]; page?: number },
    signal?: AbortSignal
  ) {
    const qs = new URLSearchParams({
      sort: params.sort ?? 'POPULAR',
      page: String(params.page ?? 1)
    });
    const genreParam = params.genres && params.genres.length > 0 ? params.genres.join(',') : params.genre;
    if (genreParam) qs.set('genre', genreParam);
    if (params.years && params.years.length > 0) {
      qs.set('years', params.years.join(','));
      if (params.years.length === 1) qs.set('year', String(params.years[0]));
    } else if (params.year) {
      qs.set('year', String(params.year));
    }
    return fetchJson<{ items: MediaItem[] }>(`/api/anilist/category?${qs.toString()}`, signal);
  },

  getMediaDetail(type: string, id: number, signal?: AbortSignal) {
    if (type.toUpperCase() === 'ANILIST') {
      return fetchJson<MediaDetails>(`/api/anilist/detail/${id}`, signal);
    }
    return fetchJson<MediaDetails>(`/api/tmdb/detail/${encodeURIComponent(type)}/${id}`, signal);
  },

  getSeasonEpisodes(tmdbId: number, seasonNumber: number, signal?: AbortSignal) {
    return fetchJson<{ episodes: EpisodeItem[] }>(`/api/tmdb/season/${tmdbId}/${seasonNumber}`, signal);
  },

  getAnimeEntryEpisodes(
    params: {
      aniListId?: number;
      entryAniListId?: number;
      seasonNumber: number;
      tmdbId?: number;
      title?: string;
      releaseDate?: string;
    },
    signal?: AbortSignal
  ) {
    const qs = new URLSearchParams({ seasonNumber: String(params.seasonNumber) });
    if (params.aniListId) qs.set('aniListId', String(params.aniListId));
    if (params.entryAniListId) qs.set('entryAniListId', String(params.entryAniListId));
    if (params.tmdbId) qs.set('tmdbId', String(params.tmdbId));
    if (params.title) qs.set('title', params.title);
    if (params.releaseDate) qs.set('releaseDate', params.releaseDate);
    return fetchJson<{ episodes: EpisodeItem[] }>(`/api/anilist/entry-episodes?${qs.toString()}`, signal);
  },

  getAnimeAvailability(
    params: {
      aniListId?: number;
      malId?: number;
      episode?: number;
      isUpcoming?: boolean;
      hasTmdbMatch?: boolean;
      hasAniZipData?: boolean;
    },
    signal?: AbortSignal
  ) {
    const qs = new URLSearchParams();
    if (params.aniListId) qs.set('aniListId', String(params.aniListId));
    if (params.malId) qs.set('malId', String(params.malId));
    if (params.episode && params.episode > 0) qs.set('episode', String(params.episode));
    if (params.isUpcoming) qs.set('isUpcoming', 'true');
    if (params.hasTmdbMatch) qs.set('hasTmdbMatch', 'true');
    if (params.hasAniZipData) qs.set('hasAniZipData', 'true');
    return fetchJson<{
      status: 'PLAYABLE' | 'UNRELEASED' | 'NO_STREAM_CONFIRMED' | 'UNKNOWN';
      hasSub: boolean | null;
      hasDub: boolean | null;
      availableEpisodes: number[];
      reason: string;
    }>(`/api/anilist/availability?${qs.toString()}`, signal);
  },

  async getAnimeAvailabilityBatch(items: Array<{ aniListId: number; malId?: number }>) {
    const res = await fetch('/api/anilist/availability/batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items })
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as {
      results: Record<number, { status: 'PLAYABLE' | 'UNRELEASED' | 'NO_STREAM_CONFIRMED' | 'UNKNOWN'; hasSub: boolean | null; hasDub: boolean | null }>;
    };
  },

  getCalendar(region: string, filter: CalendarCategoryFilter = 'ALL', signal?: AbortSignal) {
    const qs = new URLSearchParams({ region, filter });
    return fetchJson<{ entries: CalendarEntry[]; rows: CalendarRow[]; todayIso: string }>(
      `/api/tmdb/calendar?${qs.toString()}`,
      signal
    );
  },

  resolveStream(
    params: {
      tmdbId: number;
      mediaType: string;
      title: string;
      season?: number;
      episode?: number;
      tmdbSeason?: number;
      tmdbEpisode?: number;
      malId?: number;
      aniListId?: number;
      server?: string;
      dub?: boolean;
      mode?: 'auto' | 'embed';
    },
    signal?: AbortSignal
  ) {
    const qs = new URLSearchParams({
      tmdbId: String(params.tmdbId),
      mediaType: params.mediaType,
      title: params.title,
      season: String(params.season ?? 1),
      episode: String(params.episode ?? 1),
      dub: String(Boolean(params.dub))
    });
    if (params.tmdbSeason) qs.set('tmdbSeason', String(params.tmdbSeason));
    if (params.tmdbEpisode) qs.set('tmdbEpisode', String(params.tmdbEpisode));
    if (params.malId) qs.set('malId', String(params.malId));
    if (params.aniListId) qs.set('aniListId', String(params.aniListId));
    if (params.server) qs.set('server', params.server);
    if (params.mode) qs.set('mode', params.mode);
    return fetchJson<StreamResolutionResponse>(`/api/streams/resolve?${qs.toString()}`, signal);
  },

  getAniSkip(malId: number, episode: number, signal?: AbortSignal) {
    return fetchJson<{ intervals: SkipInterval[] }>(`/api/aniskip/${malId}/${episode}`, signal);
  },

  searchOnlineSubtitles(
    params: {
      tmdbId?: number;
      imdbId?: string;
      mediaType?: string;
      season?: number;
      episode?: number;
      query?: string;
      lang?: string;
    },
    signal?: AbortSignal
  ) {
    const qs = new URLSearchParams();
    if (params.tmdbId) qs.set('tmdbId', String(params.tmdbId));
    if (params.imdbId) qs.set('imdbId', params.imdbId);
    if (params.mediaType) qs.set('mediaType', params.mediaType);
    if (params.season) qs.set('season', String(params.season));
    if (params.episode) qs.set('episode', String(params.episode));
    if (params.query) qs.set('query', params.query);
    if (params.lang) qs.set('lang', params.lang);
    return fetchJson<{ tracks: SubtitleTrack[]; imdbId: string }>(`/api/subtitles/search?${qs.toString()}`, signal);
  },

  searchTorrents(q: string, category: TorrentCategory = 'ALL', signal?: AbortSignal) {
    const qs = new URLSearchParams({ q, category });
    return fetchJson<{ items: TorrentItem[] }>(`/api/torrents/search?${qs.toString()}`, signal);
  }
};
