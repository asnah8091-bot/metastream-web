import type { CategoryType, MediaItem, SortOption } from '@metaserch/shared';

function normalizeText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const prev = new Array<number>(n + 1);
  const curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1]! + 1, prev[j]! + 1, prev[j - 1]! + cost);
    }
    for (let j = 0; j <= n; j++) prev[j] = curr[j]!;
  }
  return prev[n]!;
}

export function computeFuzzyRelevanceScore(title: string, query: string): number {
  const cleanTitle = normalizeText(title);
  const cleanQuery = normalizeText(query);
  if (!cleanQuery) return 0;
  if (cleanTitle === cleanQuery) return 1000;
  if (cleanTitle.startsWith(cleanQuery)) return 850 - (cleanTitle.length - cleanQuery.length);
  if (cleanTitle.includes(cleanQuery)) return 700 - (cleanTitle.length - cleanQuery.length);

  const qWords = cleanQuery.split(' ').filter(Boolean);
  const tWords = cleanTitle.split(' ').filter(Boolean);
  let wordHits = 0;
  for (const qw of qWords) {
    if (tWords.some((tw) => tw === qw || tw.startsWith(qw) || (tw.length >= 3 && qw.length >= 3 && levenshteinDistance(tw, qw) <= 1))) {
      wordHits++;
    }
  }
  if (qWords.length > 0 && wordHits === qWords.length) {
    return 620 + wordHits * 20;
  }

  const dist = levenshteinDistance(cleanQuery, cleanTitle);
  const maxLen = Math.max(cleanTitle.length, cleanQuery.length, 1);
  const sim = 1 - dist / maxLen;
  return Math.round(sim * 500 + wordHits * 40);
}

export function rankSearchMediaResults(
  items: MediaItem[],
  query: string,
  filterTab: 'ALL' | 'MOVIE' | 'TV' | 'ANIME'
): MediaItem[] {
  const filtered = filterTab === 'ALL'
    ? items
    : items.filter((item) => String(item.mediaType).toUpperCase() === filterTab);

  const q = query.trim();
  if (!q) return filtered;

  return [...filtered].sort((a, b) => {
    const scoreA = computeFuzzyRelevanceScore(a.title, q);
    const scoreB = computeFuzzyRelevanceScore(b.title, q);
    if (scoreA !== scoreB) return scoreB - scoreA;
    return (b.popularity ?? 0) - (a.popularity ?? 0);
  });
}

export interface BrowseFilterParams {
  type: CategoryType;
  sort?: SortOption;
  genreId?: string;
  year?: number | null;
  platform?: string;
  language?: string;
  region?: string;
  upcoming?: boolean;
  ongoing?: boolean;
}

export function buildBrowseQueryParams(params: BrowseFilterParams): URLSearchParams {
  const qs = new URLSearchParams();
  qs.set('type', params.type);
  if (params.sort) qs.set('sort', params.sort);
  if (params.genreId) qs.set('genreId', params.genreId);
  if (params.year) qs.set('year', String(params.year));
  if (params.platform) qs.set('platform', params.platform);
  if (params.language) qs.set('language', params.language);
  if (params.region) qs.set('region', params.region);
  if (params.upcoming) qs.set('upcoming', 'true');
  if (params.ongoing) qs.set('ongoing', 'true');
  return qs;
}
