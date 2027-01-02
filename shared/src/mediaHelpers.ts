import type {
  CalendarCategoryFilter,
  CalendarEntry,
  CalendarRow,
  MediaItem,
  SortOption,
  TorrentHealth
} from './models.js';

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

function parseIsoUtcMs(raw?: string | null): number | null {
  if (!raw) return null;
  const clean = raw.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return null;
  const ms = Date.parse(`${clean}T00:00:00Z`);
  return Number.isNaN(ms) ? null : ms;
}

function formatUtcIso(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function formatDayTitle(dateIso: string, todayIso: string): string {
  const dateMs = parseIsoUtcMs(dateIso);
  const todayMs = parseIsoUtcMs(todayIso);
  const formatted = dateMs !== null
    ? new Intl.DateTimeFormat('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC'
      }).format(new Date(dateMs))
    : dateIso;

  if (dateMs !== null && todayMs !== null) {
    const diffDays = Math.round((dateMs - todayMs) / ONE_DAY_MS);
    if (diffDays === 0) return `Today \u2022 ${formatted}`;
    if (diffDays === 1) return `Tomorrow \u2022 ${formatted}`;
  }
  return formatted;
}

function normalizeMediaType(mediaType?: string | null): 'MOVIE' | 'TV' | 'ANIME' {
  const upper = (mediaType ?? 'MOVIE').toString().trim().toUpperCase();
  if (upper === 'TV' || upper === 'SERIES') return 'TV';
  if (upper === 'ANIME') return 'ANIME';
  return 'MOVIE';
}

export const RECENTLY_ADDED_DAYS = 6;

export function isUpcomingMedia(
  item: { releaseDate?: string | null },
  referenceNowMs: number = Date.now()
): boolean {
  const releaseMs = parseIsoUtcMs(item.releaseDate);
  if (releaseMs === null) return false;
  const todayUtcMs = Date.parse(`${formatUtcIso(referenceNowMs)}T00:00:00Z`);
  return releaseMs > todayUtcMs;
}

export function isOngoingSeriesItem(
  item: {
    mediaType?: string | null;
    releaseDate?: string | null;
    status?: string | null;
    nextEpisodeAirDate?: string | null;
    isOngoing?: boolean;
  },
  referenceNowMs: number = Date.now()
): boolean {
  const normType = normalizeMediaType(item.mediaType);
  if (normType === 'MOVIE' || isUpcomingMedia(item, referenceNowMs)) return false;
  const s = (item.status ?? '').trim().toLowerCase();
  if (s === 'ended' || s === 'canceled' || s === 'cancelled' || s === 'finished') {
    return false;
  }
  if (item.isOngoing) return true;
  if (s === 'ongoing' || s === 'releasing' || s === 'currently airing') return true;
  if (item.nextEpisodeAirDate && item.nextEpisodeAirDate.trim().length > 0) return true;
  if (s === 'returning series') {
    const releaseMs = parseIsoUtcMs(item.releaseDate);
    if (releaseMs !== null) {
      const todayUtcMs = Date.parse(`${formatUtcIso(referenceNowMs)}T00:00:00Z`);
      const days = Math.floor((todayUtcMs - releaseMs) / ONE_DAY_MS);
      return days >= 0 && days <= 30;
    }
  }
  return false;
}

export function isRecentlyAddedItem(
  item: {
    mediaType?: string | null;
    releaseDate?: string | null;
    latestEpisodeAirDate?: string | null;
  },
  referenceNowMs: number = Date.now(),
  windowDays: number = RECENTLY_ADDED_DAYS
): boolean {
  if (isUpcomingMedia(item, referenceNowMs)) return false;
  const todayUtcMs = Date.parse(`${formatUtcIso(referenceNowMs)}T00:00:00Z`);
  const isWithinWindow = (dateStr?: string | null): boolean => {
    const ms = parseIsoUtcMs(dateStr);
    if (ms === null) return false;
    const days = Math.floor((todayUtcMs - ms) / ONE_DAY_MS);
    return days >= 0 && days <= windowDays;
  };
  if (isWithinWindow(item.releaseDate)) return true;
  return normalizeMediaType(item.mediaType) !== 'MOVIE' && isWithinWindow(item.latestEpisodeAirDate);
}

export function formatReleaseDisplayDate(raw?: string | null): string {
  const ms = parseIsoUtcMs(raw);
  if (ms === null) return '';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC'
  }).format(new Date(ms));
}

export function isCamQuality(
  item: {
    mediaType?: string;
    releaseDate?: string | null;
    quality?: string | null;
    isOtt?: boolean;
    isCachedOtt?: boolean;
    ottProviders?: string[];
  },
  referenceNowMs: number = Date.now()
): boolean {
  const q = (item.quality ?? '').toLowerCase();
  if (/\b(cam|hdcam|camrip|telesync|hdts|ts|telecine|tc|scr|screener)\b/i.test(q)) {
    return true;
  }
  if (normalizeMediaType(item.mediaType) !== 'MOVIE') return false;
  if (item.isOtt || item.isCachedOtt) return false;
  if (item.ottProviders && item.ottProviders.length > 0) return false;

  const releaseMs = parseIsoUtcMs(item.releaseDate);
  if (releaseMs === null) return false;

  const todayUtcMs = Date.parse(`${formatUtcIso(referenceNowMs)}T00:00:00Z`);
  const daysSince = Math.floor((todayUtcMs - releaseMs) / ONE_DAY_MS);
  return daysSince >= 0 && daysSince <= 75;
}

export function isHigherThan1080p(item: {
  quality?: string | null;
}): boolean {
  const q = (item.quality ?? '').toLowerCase();
  if (!q) return false;
  return /\b(4k|uhd|2160p|1440p|2k)\b/i.test(q);
}

export function getQualityBadge(
  item: {
    mediaType?: string;
    releaseDate?: string | null;
    quality?: string | null;
    isOtt?: boolean;
    isCachedOtt?: boolean;
    ottProviders?: string[];
  },
  referenceNowMs: number = Date.now()
): 'CAM' | '4K UHD' | '' {
  if (isHigherThan1080p(item)) return '4K UHD';
  if (isCamQuality(item, referenceNowMs)) return 'CAM';
  return '';
}

export function classifyResolutionTier(width: number, height: number): number {
  if (width >= 3800 || height >= 2100) return 2160;
  if (width >= 2500 || height >= 1400) return 1440;
  if (width >= 1900 || height >= 1000) return 1080;
  if (width >= 1260 || height >= 700) return 720;
  if (width >= 820 || height >= 450) return 480;
  if (width >= 600 || height >= 320) return 360;
  return Math.max(height, 1);
}

export function getTorrentQualityLabel(title: string, qualityTag?: string | null): string {
  const combined = `${qualityTag ?? ''} ${title}`.toLowerCase();
  if (/\b(2160p|4k|uhd)\b/i.test(combined)) return '4K';
  if (/\b1080p\b/i.test(combined)) return '1080p';
  if (/\b720p\b/i.test(combined)) return '720p';
  if (/\b480p\b/i.test(combined)) return '480p';
  if (/\b(hdcam|camrip|cam|telesync|ts|telecine)\b/i.test(combined)) return 'CAM';
  if (qualityTag && qualityTag.trim().length > 0) return qualityTag.trim().toUpperCase();
  return 'HD';
}

export function computeTorrentHealth(seeders: number, leechers: number): TorrentHealth {
  if (seeders >= 100 || (seeders >= 40 && seeders > leechers * 2)) return 'EXCELLENT';
  if (seeders >= 25 || (seeders >= 10 && seeders >= leechers)) return 'GOOD';
  if (seeders >= 5) return 'FAIR';
  return 'POOR';
}

export function srtToWebVtt(rawSrt: string): string {
  const cleaned = rawSrt
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();

  if (!cleaned) return 'WEBVTT\n\n';
  if (/^WEBVTT\b/i.test(cleaned)) {
    return `${cleaned}\n`;
  }

  const converted = cleaned.replace(
    /(\d{2}:\d{2}:\d{2}),(\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}),(\d{3})/g,
    '$1.$2.$3'
  );
  return `WEBVTT\n\n${converted}\n`;
}

export function projectWeekdayIntoWindow(
  firstAirDateStr: string | null | undefined,
  todayIso: string,
  windowEndIso: string
): string | null {
  const firstMs = parseIsoUtcMs(firstAirDateStr);
  const todayMs = parseIsoUtcMs(todayIso);
  const windowEndMs = parseIsoUtcMs(windowEndIso);
  if (firstMs === null || todayMs === null || windowEndMs === null) return null;

  const targetDow = new Date(firstMs).getUTCDay();
  const todayDow = new Date(todayMs).getUTCDay();
  const deltaDays = (targetDow - todayDow + 7) % 7;
  const candidateMs = todayMs + deltaDays * ONE_DAY_MS;
  if (candidateMs > windowEndMs) return null;
  return formatUtcIso(candidateMs);
}

export function buildCalendarRows(
  entries: CalendarEntry[],
  filter: CalendarCategoryFilter,
  todayIso: string = new Date().toISOString().slice(0, 10)
): CalendarRow[] {
  const filtered = filter === 'ALL'
    ? entries
    : entries.filter((entry) => entry.category === filter);

  if (filtered.length === 0) return [];

  const sorted = [...filtered].sort((a, b) => {
    const byDate = a.airDate.localeCompare(b.airDate);
    if (byDate !== 0) return byDate;
    const byTime = a.timeLabel.localeCompare(b.timeLabel);
    if (byTime !== 0) return byTime;
    return a.title.localeCompare(b.title);
  });

  const grouped = new Map<string, CalendarEntry[]>();
  for (const entry of sorted) {
    const existing = grouped.get(entry.airDate);
    if (existing) {
      existing.push(entry);
    } else {
      grouped.set(entry.airDate, [entry]);
    }
  }

  const rows: CalendarRow[] = [];
  for (const [date, dayItems] of grouped.entries()) {
    rows.push({
      kind: 'header',
      stableKey: `hdr_${date}`,
      date,
      title: formatDayTitle(date, todayIso),
      count: dayItems.length
    });
    for (const item of dayItems) {
      rows.push({
        kind: 'entry',
        stableKey: `entry_${item.id}`,
        item
      });
    }
  }
  return rows;
}

const EMOJI_PATTERN = /[\p{Extended_Pictographic}\uFE0F]/u;

export function hasEmoji(text: string): boolean {
  if (!text) return false;
  return EMOJI_PATTERN.test(text);
}

export function buildServerUrl(
  template: string,
  domain: string,
  params: { id?: number | string; malId?: number | string; aniListId?: number | string; season?: number; ep?: number }
): string {
  const malStr = params.malId !== undefined && params.malId !== '' && Number(params.malId) > 0
    ? String(params.malId)
    : '';
  const aniStr = params.aniListId !== undefined && params.aniListId !== '' && Number(params.aniListId) > 0
    ? String(params.aniListId)
    : '';
  let resolved = template.replace(/\{domain\}/g, domain);
  if (resolved.includes('{aniListId}')) {
    if (resolved.includes('/embed/anilist/{aniListId}')) {
      if (aniStr) {
        resolved = resolved.replace(/\{aniListId\}/g, aniStr);
      } else if (params.id !== undefined && Number(params.id) > 0) {
        const dubSuffix = resolved.includes('dub=1') ? '?dub=1' : '';
        resolved = `https://${domain}/embed/tv/${params.id}/${params.season ?? 1}/${params.ep ?? 1}${dubSuffix}`;
      } else if (malStr) {
        resolved = resolved.replace(/\{aniListId\}/g, malStr);
      }
    } else if (aniStr) {
      resolved = resolved.replace(/\{aniListId\}/g, aniStr);
    } else if (malStr) {
      resolved = resolved.replace('/embed/ani/{aniListId}', `/embed/mal/${malStr}`).replace(/\{aniListId\}/g, malStr);
    } else {
      resolved = resolved.replace(/\{aniListId\}/g, String(params.id ?? ''));
    }
  }
  if (resolved.includes('{malId}')) {
    if (malStr) {
      resolved = resolved.replace(/\{malId\}/g, malStr);
    } else if (aniStr) {
      resolved = resolved.replace('/embed/mal/{malId}', `/embed/ani/${aniStr}`).replace(/\{malId\}/g, aniStr);
    } else {
      resolved = resolved.replace(/\{malId\}/g, String(params.id ?? ''));
    }
  }
  return resolved
    .replace(/\{id\}/g, String(params.id ?? ''))
    .replace(/\{season\}/g, String(params.season ?? 1))
    .replace(/\{ep\}/g, String(params.ep ?? 1));
}

export function parseCommaSeparatedYears(rawYear: unknown, rawYears: unknown, maxYears: number = 6): number[] {
  const combined = [String(rawYears ?? ''), String(rawYear ?? '')]
    .join(',')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n >= 1900 && n <= 2100);
  return Array.from(new Set(combined)).sort((a, b) => b - a).slice(0, maxYears);
}

export function mergeMultiYearResults(perYearLists: MediaItem[][], sort: SortOption = 'POPULAR'): MediaItem[] {
  const seen = new Set<string>();
  const keyOf = (item: MediaItem) =>
    `${item.mediaType}:${item.tmdbId > 0 ? item.tmdbId : (item.aniListId || item.id || item.title)}`;

  if (sort === 'LATEST') {
    return perYearLists
      .flat()
      .filter((item) => {
        const k = keyOf(item);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .sort((a, b) => (b.releaseDate ?? '').localeCompare(a.releaseDate ?? ''));
  }

  if (sort === 'TOP_RATED') {
    return perYearLists
      .flat()
      .filter((item) => {
        const k = keyOf(item);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .sort((a, b) => (b.voteAverage ?? 0) - (a.voteAverage ?? 0));
  }

  const maxLen = Math.max(0, ...perYearLists.map((list) => list.length));
  const interleaved: MediaItem[] = [];
  for (let i = 0; i < maxLen; i++) {
    for (const list of perYearLists) {
      const item = list[i];
      if (!item) continue;
      const k = keyOf(item);
      if (seen.has(k)) continue;
      seen.add(k);
      interleaved.push(item);
    }
  }
  return interleaved;
}

export function isManualOnlyServer(
  server: { manualOnly?: boolean; primaryDomain?: string; name?: string } | null | undefined
): boolean {
  if (!server) return false;
  if (server.manualOnly) return true;
  const domain = (server.primaryDomain ?? '').trim().toLowerCase();
  const name = (server.name ?? '').trim().toLowerCase();
  return domain.includes('vivarium.st') || name === 'vivarium';
}

const SANDBOX_SAFE_HOSTS = [
  '1337embed.wtf',
  'vidsrc.pm',
  'vidprime.top',
  'smashystream.com',
  'anyembed.xyz'
];

export const POPUP_BLOCKING_SANDBOX =
  'allow-scripts allow-same-origin allow-forms allow-presentation';

export function resolveEmbedSandbox(embedUrl: string | undefined): string | undefined {
  if (!embedUrl) return undefined;
  let host = '';
  try {
    host = new URL(embedUrl).hostname.toLowerCase();
  } catch {
    return undefined;
  }
  return SANDBOX_SAFE_HOSTS.some((d) => host === d || host.endsWith(`.${d}`))
    ? POPUP_BLOCKING_SANDBOX
    : undefined;
}

export function filterAnimeServersForDub<T extends { isDub?: boolean }>(
  servers: T[],
  isAnime: boolean,
  isDub: boolean,
  hasDub: boolean | null | undefined
): T[] {
  if (!isAnime) return servers;
  const effectiveDub = hasDub === false ? false : isDub;
  return servers.filter((srv) => {
    if (hasDub === false && srv.isDub) return false;
    return Boolean(srv.isDub) === effectiveDub;
  });
}

export function getServerCapabilityTag(
  name: string,
  primaryDomain: string,
  isAnime = false
): string {
  const lowerName = name.toLowerCase();
  const domain = primaryDomain.toLowerCase();
  if (isAnime) {
    return lowerName.includes('(dub)') ? 'Dub' : 'Japanese';
  }
  if (domain.includes('1337embed.wtf')) return 'No Ads · HD';
  if (domain.includes('vidsrc') || lowerName.includes('multi')) return 'Multi-Audio';
  if (domain.includes('vidlink')) return 'Fast DASH';
  if (domain.includes('vidplay')) return 'Fast HLS';
  if (domain.includes('autoembed') || domain.includes('smashystream')) return 'Fast';
  if (domain.includes('megacloud') || domain.includes('keepfast.st')) return 'HD Stream';
  if (domain.includes('vidy.st') || domain.includes('vivarium.st') || domain.includes('vidrift.net')) return 'Multi-Host';
  if (domain.includes('filemoon') || domain.includes('mp4upload')) return 'Backup';
  return 'Embed';
}

export function dedupeWatchHistoryEntries<
  T extends {
    mediaId: number;
    tmdbId: number;
    aniListId?: number;
    mediaType?: string;
    title?: string;
    seasonNumber?: number;
    episodeNumber?: number;
    updatedAt?: number;
  }
>(entries: T[]): T[] {
  const result: T[] = [];
  const seenKeys: Array<{ tmdbId: number; aniListId: number; mediaId: number; normTitle: string; isSeries: boolean }> = [];

  for (const item of entries) {
    const tmdbId = Number(item.tmdbId) || 0;
    const aniListId = Number(item.aniListId) || 0;
    const mediaId = Number(item.mediaId) || 0;
    const normTitle = (item.title ?? '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
    const upperType = String(item.mediaType ?? 'MOVIE').toUpperCase();
    const isSeries = upperType !== 'MOVIE' || (item.seasonNumber ?? 0) > 0 || (item.episodeNumber ?? 0) > 0;

    const already = seenKeys.some((prev) => {
      if (tmdbId > 0 && prev.tmdbId > 0 && tmdbId === prev.tmdbId) return true;
      if (aniListId > 0 && prev.aniListId > 0 && aniListId === prev.aniListId) return true;
      if (mediaId > 0 && prev.mediaId === mediaId && isSeries === prev.isSeries) return true;
      if (isSeries && prev.isSeries && normTitle.length >= 3 && normTitle === prev.normTitle) return true;
      return false;
    });

    if (!already) {
      seenKeys.push({ tmdbId, aniListId, mediaId, normTitle, isSeries });
      result.push(item);
    }
  }
  return result;
}
