import type {
  CalendarCategoryFilter,
  CalendarEntry,
  CalendarRow,
  MediaItem,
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
  params: { id?: number | string; malId?: number | string; season?: number; ep?: number }
): string {
  return template
    .replace(/\{domain\}/g, domain)
    .replace(/\{id\}/g, String(params.id ?? ''))
    .replace(/\{malId\}/g, String(params.malId ?? params.id ?? ''))
    .replace(/\{season\}/g, String(params.season ?? 1))
    .replace(/\{ep\}/g, String(params.ep ?? 1));
}
