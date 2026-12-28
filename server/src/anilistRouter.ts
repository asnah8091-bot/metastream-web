import crypto from 'node:crypto';
import { Router, json as expressJson } from 'express';
import { checkAnimeAvailability, checkAnimeAvailabilityBatch } from './animeAvailability.js';
import {
  mergeMultiYearResults,
  parseCommaSeparatedYears,
  type EpisodeItem,
  type MediaDetails,
  type MediaItem,
  type SeasonInfo,
  type SortOption
} from '@metaserch/shared';
import {
  buildChronologicalTimeline,
  sliceTmdbEpisodesForEntry,
  type AniListFranchiseNode
} from './animeFranchiseTimeline.js';
import { fetchResilientText } from './resilientFetch.js';

export interface AniListTmdbBridge {
  findBestTmdbTvShow: (title: string, releaseDate?: string) => Promise<{
    tmdbId: number;
    seasons: SeasonInfo[];
    cast?: MediaDetails['cast'];
    recommendations?: MediaItem[];
    trailerUrl?: string;
    logoUrl?: string;
  } | null>;
  getFlattenedRegularEpisodes: (tmdbId: number, seasonNumbers: number[]) => Promise<EpisodeItem[]>;
  getSpecialEpisodes: (tmdbId: number) => Promise<EpisodeItem[]>;
}

const ANILIST_GRAPHQL_URL = 'https://graphql.anilist.co';
const ANIME_GENRE_ALLOWLIST = new Set([
  'Action', 'Adventure', 'Comedy', 'Drama', 'Ecchi', 'Fantasy', 'Horror',
  'Mahou Shoujo', 'Mecha', 'Music', 'Mystery', 'Psychological', 'Romance',
  'Sci-Fi', 'Slice of Life', 'Sports', 'Supernatural', 'Thriller'
]);

interface AniListRawMedia {
  id: number;
  idMal?: number | null;
  title?: { romaji?: string | null; english?: string | null; userPreferred?: string | null };
  coverImage?: { extraLarge?: string | null; large?: string | null };
  bannerImage?: string | null;
  averageScore?: number | null;
  meanScore?: number | null;
  episodes?: number | null;
  status?: string | null;
  genres?: string[];
  popularity?: number | null;
  startDate?: { year?: number | null; month?: number | null; day?: number | null };
  description?: string | null;
  format?: string | null;
  duration?: number | null;
  nextAiringEpisode?: { episode?: number | null } | null;
}

export interface AniZipEpisodeMeta {
  title: string;
  overview: string;
  stillUrl: string;
  airDate: string;
  runtime: number;
}

export interface AniZipEpisodeBundle {
  regular: Map<number, AniZipEpisodeMeta>;
  specials: AniZipEpisodeMeta[];
}

const timelineMemoryCache = new Map<string, { expiresAt: number; seasons: SeasonInfo[] }>();
const aniZipEpisodeCache = new Map<string, { expiresAt: number; bundle: AniZipEpisodeBundle }>();
const NUMERIC_EP_KEY_RE = /^\d+$/;
const SPECIAL_EP_KEY_RE = /^S\d+$/i;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SOURCE_SUFFIX_RE = /\s*\n\s*Source:\s*.*$/i;

export function parseAniZipEpisodeBundle(raw: unknown): AniZipEpisodeBundle {
  const regular = new Map<number, AniZipEpisodeMeta>();
  const specials: AniZipEpisodeMeta[] = [];
  const episodes = (raw as { episodes?: Record<string, unknown> } | null)?.episodes;
  if (!episodes || typeof episodes !== 'object') return { regular, specials };

  for (const [rawKey, rawVal] of Object.entries(episodes)) {
    const key = rawKey.trim();
    const isRegular = NUMERIC_EP_KEY_RE.test(key);
    const isSpecial = SPECIAL_EP_KEY_RE.test(key);
    if ((!isRegular && !isSpecial) || !rawVal || typeof rawVal !== 'object') continue;
    const ep = rawVal as Record<string, unknown>;
    const titleObj = ep.title && typeof ep.title === 'object' ? (ep.title as Record<string, unknown>) : null;
    const title = ['en', 'x-jat', 'userPreferred', 'ja']
      .map((lang) => (typeof titleObj?.[lang] === 'string' ? (titleObj[lang] as string).trim() : ''))
      .find((v) => v.length > 0 && v !== 'null') ?? '';
    const rawSummary =
      (typeof ep.summary === 'string' && ep.summary.trim() !== 'null' ? ep.summary : '') ||
      (typeof ep.overview === 'string' && ep.overview.trim() !== 'null' ? ep.overview : '');
    const overview = rawSummary.replace(SOURCE_SUFFIX_RE, '').trim();
    const rawImage = typeof ep.image === 'string' ? ep.image.trim() : '';
    const stillUrl = rawImage.startsWith('https://') || rawImage.startsWith('http://') ? rawImage : '';
    const rawDate = typeof ep.airdate === 'string' ? ep.airdate.trim() : '';
    const airDate = ISO_DATE_RE.test(rawDate) ? rawDate : '';
    const runtime = typeof ep.length === 'number' && Number.isFinite(ep.length) && ep.length > 0 ? Math.round(ep.length) : 0;
    if (!title && !overview && !stillUrl && !airDate && runtime <= 0) continue;
    const meta: AniZipEpisodeMeta = { title, overview, stillUrl, airDate, runtime };
    if (isRegular) {
      const epNum = Number(key);
      if (Number.isInteger(epNum) && epNum > 0) regular.set(epNum, meta);
    } else {
      specials.push(meta);
    }
  }
  return { regular, specials };
}

export function parseAniZipEpisodesJson(raw: unknown): Map<number, AniZipEpisodeMeta> {
  return parseAniZipEpisodeBundle(raw).regular;
}

export function matchSpecialMetaFromParent(
  specials: AniZipEpisodeMeta[],
  entryTitle: string,
  airDate: string
): AniZipEpisodeMeta | null {
  if (specials.length === 0) return null;
  const normEntry = entryTitle
    .toLowerCase()
    .replace(/^(ova|special|sp):\s*/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (normEntry) {
    const byTitle = specials.find((sp) => {
      const normSp = sp.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      return normSp.length >= 3 && (normEntry === normSp || normEntry.includes(normSp) || normSp.includes(normEntry));
    });
    if (byTitle) return byTitle;
  }
  if (airDate.length === 10) {
    const byDate = specials.find((sp) => sp.airDate === airDate);
    if (byDate) return byDate;
  }
  return null;
}

export function mergeAniZipEpisodes(
  episodes: EpisodeItem[],
  metaMap: Map<number, AniZipEpisodeMeta>
): EpisodeItem[] {
  if (episodes.length === 0 || metaMap.size === 0) return episodes;
  return episodes.map((ep) => {
    const m = metaMap.get(ep.episodeNumber);
    if (!m) return ep;
    return {
      ...ep,
      name: m.title || ep.name,
      overview: m.overview || ep.overview,
      stillUrl: m.stillUrl || ep.stillUrl,
      airDate: m.airDate || ep.airDate,
      runtime: m.runtime > 0 ? m.runtime : ep.runtime
    };
  });
}

async function fetchAniZipBundle(aniListId = 0, malId = 0): Promise<AniZipEpisodeBundle> {
  if (aniListId <= 0 && malId <= 0) return { regular: new Map(), specials: [] };
  const cacheKey = aniListId > 0 ? `anilist_id=${aniListId}` : `mal_id=${malId}`;
  const cached = aniZipEpisodeCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.bundle;
  try {
    const res = await fetchResilientText(`https://api.ani.zip/mappings?${cacheKey}`, {
      timeoutMs: 4000,
      headers: { Accept: 'application/json' }
    });
    if (!res.ok || !res.body) return { regular: new Map(), specials: [] };
    const bundle = parseAniZipEpisodeBundle(JSON.parse(res.body));
    if (bundle.regular.size > 0 || bundle.specials.length > 0) {
      aniZipEpisodeCache.set(cacheKey, { expiresAt: Date.now() + 30 * 60 * 1000, bundle });
    }
    return bundle;
  } catch {
    return { regular: new Map(), specials: [] };
  }
}

async function enrichEpisodesWithAniZip(
  episodes: EpisodeItem[],
  aniListId = 0,
  malId = 0,
  parentAniListId = 0,
  parentMalId = 0,
  entryFormat = 'TV',
  entryTitle = '',
  entryAirDate = ''
): Promise<EpisodeItem[]> {
  if (episodes.length === 0) return episodes;
  const own = await fetchAniZipBundle(aniListId, malId);
  if (own.regular.size > 0) {
    return mergeAniZipEpisodes(episodes, own.regular);
  }
  const fmt = entryFormat.toUpperCase();
  if ((fmt === 'OVA' || fmt === 'SPECIAL') && (parentAniListId > 0 || parentMalId > 0)) {
    const parent = await fetchAniZipBundle(parentAniListId, parentMalId);
    const matched = matchSpecialMetaFromParent(parent.specials, entryTitle, entryAirDate);
    if (matched) {
      return mergeAniZipEpisodes(episodes, new Map([[1, matched]]));
    }
  }
  return episodes;
}

function sanitizeTitleForSearch(raw: string): string {
  return raw
    .replace(/\s*\(\d{4}\)/g, '')
    .replace(/\s*\[[^\]]*]/g, '')
    .replace(/\s*[:-]?\s*(?:season|part|cour)\s*\d+.*$/i, '')
    .replace(/\s+-\s+final\s+season.*$/i, '')
    .trim() || raw.trim();
}

function formatAniListAirDate(sd?: { year?: number | null; month?: number | null; day?: number | null }): string {
  const y = sd?.year ?? 0;
  const m = sd?.month ?? 0;
  const d = sd?.day ?? 0;
  if (y > 0 && m > 0 && d > 0) return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  if (y > 0 && m > 0) return `${y}-${String(m).padStart(2, '0')}`;
  if (y > 0) return String(y);
  return '';
}

function toFranchiseNode(raw: AniListRawMedia & { isAdult?: boolean }, sequelIds: number[] = []): AniListFranchiseNode | null {
  if (!raw?.id || raw.isAdult) return null;
  const title = raw.title?.english?.trim()
    || raw.title?.userPreferred?.trim()
    || raw.title?.romaji?.trim()
    || '';
  if (!title) return null;
  const poster = raw.coverImage?.extraLarge || raw.coverImage?.large || '';
  return {
    id: raw.id,
    malId: raw.idMal ?? 0,
    format: (raw.format || 'TV').toUpperCase(),
    episodes: raw.episodes ?? 0,
    durationMinutes: raw.duration ?? 24,
    status: raw.status ?? '',
    nextAiringEpisode: raw.nextAiringEpisode?.episode ?? 0,
    title,
    romajiTitle: raw.title?.romaji ?? '',
    airDate: formatAniListAirDate(raw.startDate),
    sortYear: raw.startDate?.year ?? 0,
    sortMonth: raw.startDate?.month ?? 0,
    sortDay: raw.startDate?.day ?? 0,
    posterUrl: poster,
    backdropUrl: raw.bannerImage || poster,
    overview: stripHtml(raw.description),
    sequelIds
  };
}

export async function findBestRootAniListId(title: string, releaseDate: string = ''): Promise<number> {
  const clean = sanitizeTitleForSearch(title);
  if (!clean) return 0;
  const targetYear = Number(releaseDate.slice(0, 4)) || 0;
  const gql = `
    query ($search: String) {
      Page(page: 1, perPage: 10) {
        media(search: $search, type: ANIME, isAdult: false, sort: [SEARCH_MATCH, POPULARITY_DESC]) {
          id idMal format episodes status popularity
          title { romaji english userPreferred }
          startDate { year month day }
        }
      }
    }
  `;
  const data = await queryAniListGraphQL<{
    Page?: { media?: Array<AniListRawMedia & { format?: string }> };
  }>(gql, { search: clean }, 30 * 60 * 1000);
  const items = data?.Page?.media ?? [];
  const normQuery = clean.toLowerCase().replace(/[^a-z0-9]/g, '');

  let bestId = 0;
  let bestScore = -1e9;
  for (const item of items) {
    let score = item.format === 'TV' ? 25 : (item.format === 'OVA' || item.format === 'SPECIAL' ? -10 : 0);
    const titles = [item.title?.english, item.title?.userPreferred, item.title?.romaji].filter(Boolean) as string[];
    for (const c of titles) {
      const nc = c.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (nc === normQuery) score += 100;
      else if (nc && (nc.includes(normQuery) || normQuery.includes(nc))) score += 35;
    }
    const y = item.startDate?.year ?? 0;
    if (targetYear > 0 && y > 0) {
      const diff = Math.abs(y - targetYear);
      score += diff === 0 ? 80 : diff === 1 ? 30 : -25;
    }
    if (score > bestScore) {
      bestScore = score;
      bestId = item.id;
    }
  }
  return bestId;
}

export async function resolveAnimeFranchiseTimeline(params: {
  title: string;
  aniListId?: number;
  releaseDate?: string;
  tmdbSeasons?: SeasonInfo[];
}): Promise<SeasonInfo[]> {
  const cleanTitle = sanitizeTitleForSearch(params.title || 'Anime');
  const aniId = params.aniListId && params.aniListId > 0 ? params.aniListId : 0;
  const tmdbKey = (params.tmdbSeasons ?? [])
    .filter((s) => s.seasonNumber >= 1)
    .map((s) => `${s.seasonNumber}:${s.episodeCount}`)
    .join(',');
  const cacheKey = `${aniId}|${cleanTitle.toLowerCase()}|${tmdbKey}`;
  const cached = timelineMemoryCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.seasons;
  }

  const startId = aniId > 0 ? aniId : await findBestRootAniListId(params.title, params.releaseDate ?? '');
  if (startId <= 0) return [];

  const batchGql = `
    query ($ids: [Int]) {
      Page(page: 1, perPage: 50) {
        media(id_in: $ids, type: ANIME) {
          id idMal type format episodes duration status isAdult
          title { romaji english userPreferred }
          coverImage { extraLarge large }
          bannerImage
          startDate { year month day }
          nextAiringEpisode { episode }
          description(asHtml: false)
          relations {
            edges {
              relationType
              node {
                id idMal type format episodes duration status isAdult
                title { romaji english userPreferred }
                coverImage { extraLarge large }
                bannerImage
                startDate { year month day }
              }
            }
          }
        }
      }
    }
  `;

  type GraphMedia = AniListRawMedia & {
    isAdult?: boolean;
    relations?: {
      edges?: Array<{
        relationType?: string;
        node?: (AniListRawMedia & { isAdult?: boolean; type?: string }) | null;
      }>;
    };
  };

  const visited = new Map<number, AniListFranchiseNode>();
  const spineExpanded = new Set<number>();
  let frontier = [startId];
  let hops = 0;

  while (frontier.length > 0 && visited.size < 34 && hops < 6) {
    hops++;
    const batch = frontier.filter((x) => !spineExpanded.has(x)).slice(0, 25);
    if (batch.length === 0) break;
    batch.forEach((x) => spineExpanded.add(x));
    const data = await queryAniListGraphQL<{ Page?: { media?: GraphMedia[] } }>(
      batchGql,
      { ids: batch },
      30 * 60 * 1000
    );
    const arr = data?.Page?.media ?? [];
    if (arr.length === 0) break;
    const nextSet = new Set<number>();

    for (const m of arr) {
      const sequelIds: number[] = [];
      for (const edge of m.relations?.edges ?? []) {
        const n = edge.node;
        if (!n || n.type !== 'ANIME' || n.isAdult) continue;
        const rel = edge.relationType ?? '';
        if (rel === 'SEQUEL' && n.id > 0) sequelIds.push(n.id);
        if (rel === 'SEQUEL' || rel === 'PREQUEL' || rel === 'PARENT') {
          const parsedRel = toFranchiseNode(n);
          if (parsedRel && !visited.has(parsedRel.id)) visited.set(parsedRel.id, parsedRel);
          if (!spineExpanded.has(n.id)) nextSet.add(n.id);
        } else if (rel === 'SIDE_STORY') {
          const parsedSide = toFranchiseNode(n);
          if (parsedSide && !visited.has(parsedSide.id)) visited.set(parsedSide.id, parsedSide);
        }
      }
      const fullNode = toFranchiseNode(m, sequelIds);
      if (fullNode) visited.set(fullNode.id, fullNode);
    }
    frontier = [...nextSet];
  }

  const timeline = buildChronologicalTimeline([...visited.values()], params.tmdbSeasons ?? [], cleanTitle);
  if (timeline.length > 0) {
    const entry = { expiresAt: Date.now() + 30 * 60 * 1000, seasons: timeline };
    timelineMemoryCache.set(cacheKey, entry);
    for (const s of timeline) {
      if (s.aniListId) {
        timelineMemoryCache.set(`${s.aniListId}|${cleanTitle.toLowerCase()}|${tmdbKey}`, entry);
      }
    }
  }
  return timeline;
}

export async function buildEpisodesForFranchiseEntry(params: {
  timeline: SeasonInfo[];
  entry: SeasonInfo;
  tmdbId: number;
  tmdbSeasons: SeasonInfo[];
  fallbackBackdrop: string;
  tmdbBridge?: AniListTmdbBridge;
}): Promise<EpisodeItem[]> {
  const { timeline, entry, tmdbId, tmdbSeasons, fallbackBackdrop, tmdbBridge } = params;
  const fmt = (entry.entryFormat || 'TV').toUpperCase();
  const seasonNums = tmdbSeasons.map((s) => s.seasonNumber).filter((n) => n >= 1);

  const baseEpisodes =
    fmt === 'TMDB_SEASON' && tmdbId > 0 && entry.tmdbSeasonNumber && tmdbBridge
      ? await tmdbBridge.getFlattenedRegularEpisodes(tmdbId, [entry.tmdbSeasonNumber])
      : await (async () => {
          let regularEps: EpisodeItem[] = [];
          let specialEps: EpisodeItem[] = [];
          if (tmdbId > 0 && tmdbBridge) {
            if (fmt === 'TV' || fmt === 'TV_SHORT' || fmt === 'ONA') {
              regularEps = await tmdbBridge.getFlattenedRegularEpisodes(tmdbId, seasonNums.length > 0 ? seasonNums : [1]);
            } else if (fmt === 'OVA' || fmt === 'SPECIAL') {
              specialEps = await tmdbBridge.getSpecialEpisodes(tmdbId);
            }
          }

          const nextTv = timeline.find(
            (s) =>
              s.seasonNumber > entry.seasonNumber &&
              (s.entryFormat === 'TV' || s.entryFormat === 'TV_SHORT' || s.entryFormat === 'ONA') &&
              s.airDate.length === 10
          );

          return sliceTmdbEpisodesForEntry({
            allRegularTmdbEpisodes: regularEps,
            specialTmdbEpisodes: specialEps,
            entry,
            nextTvAirDate: nextTv?.airDate ?? '',
            fallbackBackdrop
          });
        })();

  const parentTv = timeline.find((s) => {
    const f = (s.entryFormat || '').toUpperCase();
    return (f === 'TV' || f === 'TV_SHORT' || f === 'ONA') && ((s.aniListId || 0) > 0 || (s.malId || 0) > 0);
  });
  return enrichEpisodesWithAniZip(
    baseEpisodes,
    entry.aniListId || 0,
    entry.malId || 0,
    parentTv?.aniListId || 0,
    parentTv?.malId || 0,
    fmt,
    entry.entryTitle || entry.shortLabel || entry.name || '',
    entry.airDate || ''
  );
}

function stripHtml(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();
}

export function mapAniListToMediaItem(raw: AniListRawMedia): MediaItem {
  const title = raw.title?.english?.trim()
    || raw.title?.userPreferred?.trim()
    || raw.title?.romaji?.trim()
    || 'Anime';
  const y = raw.startDate?.year ?? 0;
  const m = String(raw.startDate?.month ?? 1).padStart(2, '0');
  const d = String(raw.startDate?.day ?? 1).padStart(2, '0');
  const releaseDate = y > 0 ? `${y}-${m}-${d}` : '';
  const scoreTen = ((raw.averageScore ?? raw.meanScore ?? 0) / 10);
  const poster = raw.coverImage?.extraLarge || raw.coverImage?.large || '';

  return {
    id: raw.id,
    tmdbId: 0,
    aniListId: raw.id,
    malId: raw.idMal ?? undefined,
    title,
    overview: stripHtml(raw.description),
    posterUrl: poster,
    backdropUrl: raw.bannerImage || poster,
    releaseDate,
    voteAverage: Number(scoreTen.toFixed(1)),
    voteCount: raw.popularity ? Math.max(50, Math.round(raw.popularity / 10)) : 50,
    mediaType: 'ANIME',
    genres: Array.isArray(raw.genres) ? raw.genres : ['Anime'],
    popularity: raw.popularity ?? 0,
    originalLanguage: 'ja',
    isOngoing: raw.status === 'RELEASING',
    status: raw.status ?? undefined
  };
}

export async function queryAniListGraphQL<T = unknown>(
  query: string,
  variables: Record<string, unknown>,
  cacheTtlMs: number = 10 * 60 * 1000
): Promise<T | null> {
  const queryHash = crypto.createHash('sha1').update(query).digest('hex');
  const cacheKey = `anilist:${JSON.stringify(variables)}:${queryHash}`;
  const res = await fetchResilientText(ANILIST_GRAPHQL_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
      'user-agent': 'MetaStream-Web/1.0'
    },
    body: JSON.stringify({ query, variables }),
    cacheTtlMs,
    cacheKey
  });
  if (!res.ok || !res.body) return null;
  try {
    const parsed = JSON.parse(res.body) as { data?: T };
    return parsed.data ?? null;
  } catch {
    return null;
  }
}

export async function fetchAniListWeeklySchedule(
  startEpochSec: number,
  endEpochSec: number
): Promise<Array<{ airingAtEpochSec: number; episode: number; media: MediaItem }>> {
  const gql = `
    query ($start: Int, $end: Int, $page: Int) {
      Page(page: $page, perPage: 50) {
        airingSchedules(airingAt_greater: $start, airingAt_lesser: $end, sort: [TIME]) {
          airingAt
          episode
          media {
            id
            idMal
            isAdult
            type
            title { romaji english userPreferred }
            coverImage { extraLarge large }
            bannerImage
            averageScore
            episodes
            status
            genres
            popularity
            startDate { year month day }
            description(asHtml: false)
          }
        }
      }
    }
  `;
  const data = await queryAniListGraphQL<{
    Page?: {
      airingSchedules?: Array<{
        airingAt: number;
        episode: number;
        media?: AniListRawMedia & { isAdult?: boolean; type?: string };
      }>;
    };
  }>(gql, { start: startEpochSec, end: endEpochSec, page: 1 }, 5 * 60 * 1000);

  const items = data?.Page?.airingSchedules ?? [];
  const results: Array<{ airingAtEpochSec: number; episode: number; media: MediaItem }> = [];
  for (const row of items) {
    if (!row.media || row.media.isAdult || (row.media.type && row.media.type !== 'ANIME')) continue;
    results.push({
      airingAtEpochSec: row.airingAt,
      episode: row.episode,
      media: mapAniListToMediaItem(row.media)
    });
  }
  return results;
}

export async function resolveAniListIdsByTitle(title: string, aniListId?: number): Promise<{
  aniListId: number;
  malId: number;
  title: string;
  episodes: number;
  posterUrl: string;
}> {
  if (aniListId && aniListId > 0) {
    const gql = `
      query ($id: Int) {
        Media(id: $id, type: ANIME) {
          id
          idMal
          episodes
          title { romaji english userPreferred }
          coverImage { large }
        }
      }
    `;
    const data = await queryAniListGraphQL<{ Media?: AniListRawMedia }>(gql, { id: aniListId }, 60 * 60 * 1000);
    const m = data?.Media;
    if (m) {
      return {
        aniListId: m.id,
        malId: m.idMal ?? 0,
        title: m.title?.english || m.title?.userPreferred || m.title?.romaji || title,
        episodes: m.episodes ?? 0,
        posterUrl: m.coverImage?.large ?? ''
      };
    }
  }

  const gqlSearch = `
    query ($search: String) {
      Page(page: 1, perPage: 5) {
        media(search: $search, type: ANIME, isAdult: false, sort: [SEARCH_MATCH, POPULARITY_DESC]) {
          id
          idMal
          episodes
          title { romaji english userPreferred }
          coverImage { large }
        }
      }
    }
  `;
  const data = await queryAniListGraphQL<{ Page?: { media?: AniListRawMedia[] } }>(
    gqlSearch,
    { search: title.trim() },
    60 * 60 * 1000
  );
  const first = data?.Page?.media?.[0];
  if (!first) {
    return { aniListId: aniListId ?? 0, malId: 0, title, episodes: 0, posterUrl: '' };
  }
  return {
    aniListId: first.id,
    malId: first.idMal ?? 0,
    title: first.title?.english || first.title?.userPreferred || first.title?.romaji || title,
    episodes: first.episodes ?? 0,
    posterUrl: first.coverImage?.large ?? ''
  };
}

export function createAniListRouter(tmdbBridge?: AniListTmdbBridge): Router {
  const router = Router();

  router.get('/trending', async (req, res) => {
    try {
      const page = Math.max(1, Number(req.query.page ?? 1));
      const gql = `
        query ($page: Int) {
          Page(page: $page, perPage: 20) {
            media(type: ANIME, isAdult: false, sort: [TRENDING_DESC, POPULARITY_DESC]) {
              id idMal title { romaji english userPreferred }
              coverImage { extraLarge large } bannerImage averageScore meanScore
              episodes status genres popularity startDate { year month day } description(asHtml: false)
            }
          }
        }
      `;
      const data = await queryAniListGraphQL<{ Page?: { media?: AniListRawMedia[] } }>(gql, { page });
      res.json({ items: (data?.Page?.media ?? []).map(mapAniListToMediaItem) });
    } catch (err) {
      res.status(502).json({ error: (err as Error).message, items: [] });
    }
  });

  router.get('/search', async (req, res) => {
    try {
      const q = String(req.query.q ?? '').trim();
      const page = Math.max(1, Number(req.query.page ?? 1));
      if (!q) {
        res.json({ items: [] });
        return;
      }
      const gql = `
        query ($search: String, $page: Int) {
          Page(page: $page, perPage: 20) {
            media(search: $search, type: ANIME, isAdult: false, sort: [SEARCH_MATCH, POPULARITY_DESC]) {
              id idMal title { romaji english userPreferred }
              coverImage { extraLarge large } bannerImage averageScore meanScore
              episodes status genres popularity startDate { year month day } description(asHtml: false)
            }
          }
        }
      `;
      const data = await queryAniListGraphQL<{ Page?: { media?: AniListRawMedia[] } }>(gql, { search: q, page });
      res.json({ items: (data?.Page?.media ?? []).map(mapAniListToMediaItem) });
    } catch (err) {
      res.status(502).json({ error: (err as Error).message, items: [] });
    }
  });

  router.get('/category', async (req, res) => {
    try {
      const rawSort = String(req.query.sort ?? 'POPULAR').toUpperCase();
      const sortParam: SortOption = rawSort === 'TOP_RATED' ? 'TOP_RATED' : rawSort === 'LATEST' ? 'LATEST' : 'POPULAR';
      const genreRaw = String(req.query.genre ?? '').trim();
      const yearsList = parseCommaSeparatedYears(req.query.year, req.query.years);
      const page = Math.max(1, Number(req.query.page ?? 1));

      const sortList = sortParam === 'TOP_RATED'
        ? ['SCORE_DESC', 'POPULARITY_DESC']
        : sortParam === 'LATEST'
          ? ['START_DATE_DESC']
          : ['POPULARITY_DESC'];
      const genreIn = genreRaw
        .split(',')
        .map((g) => g.trim())
        .filter((g) => ANIME_GENRE_ALLOWLIST.has(g));

      const gql = `
        query ($page: Int, $sort: [MediaSort], $genres: [String], $year: Int) {
          Page(page: $page, perPage: 20) {
            media(type: ANIME, isAdult: false, sort: $sort, genre_in: $genres, seasonYear: $year) {
              id idMal title { romaji english userPreferred }
              coverImage { extraLarge large } bannerImage averageScore meanScore
              episodes status genres popularity startDate { year month day } description(asHtml: false)
            }
          }
        }
      `;
      const queryYear = async (yr: number | null): Promise<MediaItem[]> => {
        const vars: Record<string, unknown> = {
          page,
          sort: sortList,
          genres: genreIn.length > 0 ? genreIn : undefined,
          year: yr ?? undefined
        };
        const data = await queryAniListGraphQL<{ Page?: { media?: AniListRawMedia[] } }>(gql, vars);
        return (data?.Page?.media ?? []).map(mapAniListToMediaItem);
      };

      const items = yearsList.length <= 1
        ? await queryYear(yearsList[0] ?? null)
        : mergeMultiYearResults(
            await Promise.all(yearsList.map((yr) => queryYear(yr).catch(() => []))),
            sortParam
          );
      res.json({ items });
    } catch (err) {
      res.status(502).json({ error: (err as Error).message, items: [] });
    }
  });

  router.get('/resolve-ids', async (req, res) => {
    try {
      const title = String(req.query.title ?? '').trim();
      const aniListId = Number(req.query.aniListId ?? 0) || undefined;
      if (!title && !aniListId) {
        res.status(400).json({ error: 'title or aniListId required' });
        return;
      }
      const bundle = await resolveAniListIdsByTitle(title, aniListId);
      res.json(bundle);
    } catch (err) {
      res.status(502).json({ error: (err as Error).message });
    }
  });

  router.get('/detail/:id', async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid AniList ID' });
        return;
      }
      const gql = `
        query ($id: Int) {
          Media(id: $id, type: ANIME) {
            id
            idMal
            title { romaji english userPreferred }
            coverImage { extraLarge large }
            bannerImage
            averageScore
            meanScore
            episodes
            duration
            status
            genres
            popularity
            startDate { year month day }
            description(asHtml: false)
            characters(perPage: 16, sort: [ROLE, FAVOURITES_DESC]) {
              edges {
                role
                node {
                  id
                  name { full }
                  image { large }
                }
              }
            }
            recommendations(perPage: 12, sort: [RATING_DESC]) {
              nodes {
                mediaRecommendation {
                  id
                  idMal
                  isAdult
                  type
                  title { romaji english userPreferred }
                  coverImage { extraLarge large }
                  bannerImage
                  averageScore
                  episodes
                  status
                  genres
                  popularity
                  startDate { year month day }
                }
              }
            }
          }
        }
      `;
      interface AniListDetailRaw extends AniListRawMedia {
        duration?: number | null;
        characters?: {
          edges?: Array<{
            role?: string;
            node?: { id: number; name?: { full?: string }; image?: { large?: string } };
          }>;
        };
        recommendations?: {
          nodes?: Array<{
            mediaRecommendation?: (AniListRawMedia & { isAdult?: boolean; type?: string }) | null;
          }>;
        };
      }
      const data = await queryAniListGraphQL<{ Media?: AniListDetailRaw }>(gql, { id }, 15 * 60 * 1000);
      const raw = data?.Media;
      if (!raw) {
        res.status(404).json({ error: 'Anime not found' });
        return;
      }
      const base = mapAniListToMediaItem(raw);
      const tmdbMatch = tmdbBridge ? await tmdbBridge.findBestTmdbTvShow(base.title, base.releaseDate).catch(() => null) : null;
      const tmdbSeasons = tmdbMatch?.seasons ?? [];
      const timeline = await resolveAnimeFranchiseTimeline({
        title: base.title,
        aniListId: raw.id,
        releaseDate: base.releaseDate,
        tmdbSeasons
      });

      const activeSeason = timeline.find((s) => s.aniListId === raw.id) ?? timeline[0];
      const epCount = Math.max(1, Math.min(raw.episodes ?? activeSeason?.episodeCount ?? 12, 500));
      const runtimeMin = raw.duration ?? 24;
      const fallbackEpisodes: EpisodeItem[] = Array.from({ length: epCount }, (_, idx) => ({
        id: raw.id * 10000 + idx + 1,
        seasonNumber: activeSeason?.seasonNumber ?? 1,
        episodeNumber: idx + 1,
        name: `Episode ${idx + 1}`,
        overview: `${base.title} - Episode ${idx + 1}`,
        stillUrl: base.backdropUrl || base.posterUrl,
        airDate: base.releaseDate,
        runtime: runtimeMin
      }));

      const initialEpisodes = activeSeason && timeline.length > 0
        ? await buildEpisodesForFranchiseEntry({
            timeline,
            entry: activeSeason,
            tmdbId: tmdbMatch?.tmdbId ?? 0,
            tmdbSeasons,
            fallbackBackdrop: base.backdropUrl || base.posterUrl,
            tmdbBridge
          })
        : await enrichEpisodesWithAniZip(fallbackEpisodes, raw.id, raw.idMal ?? 0);

      const finalSeasons: SeasonInfo[] = timeline.length > 0
        ? timeline.map((s) => (s.seasonNumber === activeSeason?.seasonNumber ? { ...s, episodes: initialEpisodes } : s))
        : [
            {
              id: raw.id,
              seasonNumber: 1,
              name: 'Season 1',
              pillLabel: `Season 1 (${epCount} Ep)`,
              shortLabel: 'Season 1',
              entryTitle: base.title,
              entryFormat: raw.format || 'TV',
              aniListId: raw.id,
              malId: raw.idMal ?? undefined,
              tvSeasonNumber: 1,
              episodeCount: epCount,
              airDate: base.releaseDate,
              posterUrl: base.posterUrl,
              episodes: fallbackEpisodes
            }
          ];

      const cast = (tmdbMatch?.cast && tmdbMatch.cast.length > 0)
        ? tmdbMatch.cast
        : (raw.characters?.edges ?? [])
            .filter((e) => Boolean(e.node?.name?.full))
            .map((e) => ({
              id: e.node!.id,
              name: e.node!.name!.full!,
              character: e.role || 'Character',
              profileUrl: e.node!.image?.large || ''
            }));

      const recommendations = (raw.recommendations?.nodes ?? [])
        .map((n) => n.mediaRecommendation)
        .filter((m): m is AniListRawMedia & { isAdult?: boolean; type?: string } => Boolean(m && !m.isAdult))
        .map(mapAniListToMediaItem);

      const details: MediaDetails = {
        ...base,
        tmdbId: tmdbMatch?.tmdbId ?? 0,
        logoUrl: tmdbMatch?.logoUrl,
        trailerUrl: tmdbMatch?.trailerUrl,
        runtime: runtimeMin,
        numberOfSeasons: finalSeasons.length,
        numberOfEpisodes: finalSeasons.reduce((acc, s) => acc + Math.max(0, s.episodeCount), 0) || epCount,
        seasons: finalSeasons,
        cast,
        recommendations: recommendations.length > 0 ? recommendations : (tmdbMatch?.recommendations ?? []),
        similar: []
      };
      res.json(details);
    } catch (err) {
      res.status(502).json({ error: (err as Error).message });
    }
  });

  router.get('/entry-episodes', async (req, res) => {
    try {
      const aniListId = Math.max(0, Number(req.query.aniListId ?? 0) || 0);
      const entryAniListId = Math.max(0, Number(req.query.entryAniListId ?? 0) || 0);
      const seasonNumber = Math.max(1, Number(req.query.seasonNumber ?? 1) || 1);
      let tmdbId = Math.max(0, Number(req.query.tmdbId ?? 0) || 0);
      const title = String(req.query.title ?? '').trim();
      const releaseDate = String(req.query.releaseDate ?? '').trim();

      let tmdbSeasons: SeasonInfo[] = [];
      if (tmdbId > 0 && tmdbBridge) {
        const matched = await tmdbBridge.findBestTmdbTvShow(title, releaseDate).catch(() => null);
        if (matched && matched.tmdbId === tmdbId) tmdbSeasons = matched.seasons;
      } else if (tmdbBridge && title) {
        const matched = await tmdbBridge.findBestTmdbTvShow(title, releaseDate).catch(() => null);
        if (matched) {
          tmdbId = matched.tmdbId;
          tmdbSeasons = matched.seasons;
        }
      }

      const timeline = await resolveAnimeFranchiseTimeline({
        title: title || 'Anime',
        aniListId: aniListId || entryAniListId,
        releaseDate,
        tmdbSeasons
      });
      const entry =
        (entryAniListId > 0 ? timeline.find((s) => s.aniListId === entryAniListId) : undefined) ??
        timeline.find((s) => s.seasonNumber === seasonNumber) ??
        timeline[0];

      if (!entry) {
        res.json({ episodes: [] });
        return;
      }
      const episodes = await buildEpisodesForFranchiseEntry({
        timeline,
        entry,
        tmdbId,
        tmdbSeasons,
        fallbackBackdrop: entry.backdropUrl || entry.posterUrl || '',
        tmdbBridge
      });
      res.json({ episodes });
    } catch (err) {
      res.status(502).json({ error: (err as Error).message, episodes: [] });
    }
  });

  router.get('/availability', async (req, res) => {
    try {
      const aniListId = Math.max(0, Number(req.query.aniListId ?? 0) || 0);
      const malId = Math.max(0, Number(req.query.malId ?? 0) || 0);
      const episode = Math.max(1, Number(req.query.episode ?? 1) || 1);
      const isUpcoming = String(req.query.isUpcoming ?? 'false').toLowerCase() === 'true';
      const hasTmdbMatch = String(req.query.hasTmdbMatch ?? 'false').toLowerCase() === 'true';
      const hasAniZipData = String(req.query.hasAniZipData ?? 'false').toLowerCase() === 'true';
      const result = await checkAnimeAvailability({
        aniListId,
        malId,
        isUpcoming,
        hasTmdbMatch,
        hasAniZipData,
        episode
      });
      res.json(result);
    } catch (err) {
      res.json({
        status: 'UNKNOWN',
        hasSub: null,
        hasDub: null,
        availableEpisodes: [],
        reason: (err as Error).message,
        checkedAtMs: Date.now()
      });
    }
  });

  router.post('/availability/batch', expressJson({ limit: '16kb' }), async (req, res) => {
    try {
      const rawItems = Array.isArray((req.body as { items?: unknown })?.items)
        ? ((req.body as { items: Array<{ aniListId: number; malId?: number }> }).items)
        : [];
      const results = await checkAnimeAvailabilityBatch(rawItems);
      res.json({ results });
    } catch {
      res.json({ results: {} });
    }
  });

  return router;
}
