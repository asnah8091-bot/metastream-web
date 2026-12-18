import {
  ANIME_GENRES,
  SEARCH_GENRES,
  type CategoryType,
  type GenreSpec,
  type MediaItem,
  type SortOption,
  type UnifiedGenreSpec
} from '@metaserch/shared';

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
  genreIds?: string[];
  year?: number | null;
  years?: number[];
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
  const genreJoined = params.genreIds && params.genreIds.length > 0 ? params.genreIds.join(',') : params.genreId;
  if (genreJoined) qs.set('genreId', genreJoined);
  if (params.years && params.years.length > 0) {
    qs.set('years', params.years.join(','));
    if (params.years.length === 1) qs.set('year', String(params.years[0]));
  } else if (params.year) {
    qs.set('year', String(params.year));
  }
  if (params.platform) qs.set('platform', params.platform);
  if (params.language) qs.set('language', params.language);
  if (params.region) qs.set('region', params.region);
  if (params.upcoming) qs.set('upcoming', 'true');
  if (params.ongoing) qs.set('ongoing', 'true');
  return qs;
}

export const ALL_BROWSE_CATEGORIES: CategoryType[] = ['MOVIES', 'SHOWS', 'ANIME'];

const CURRENT_BROWSE_YEAR = new Date().getFullYear();
export const BROWSE_YEAR_OPTIONS: number[] = Array.from(
  { length: CURRENT_BROWSE_YEAR - 1970 + 1 },
  (_, i) => CURRENT_BROWSE_YEAR - i
);

export function isAllCategoriesSelected(selected: CategoryType[]): boolean {
  return ALL_BROWSE_CATEGORIES.every((cat) => selected.includes(cat));
}

export function toggleCategorySelection(current: CategoryType[], tapped: CategoryType): CategoryType[] {
  if (isAllCategoriesSelected(current)) {
    return [tapped];
  }
  const has = current.includes(tapped);
  const next = has ? current.filter((c) => c !== tapped) : [...current, tapped];
  if (next.length === 0 || isAllCategoriesSelected(next)) {
    return [...ALL_BROWSE_CATEGORIES];
  }
  return ALL_BROWSE_CATEGORIES.filter((c) => next.includes(c));
}

export function supportsCategoryGenre(spec: UnifiedGenreSpec, category: CategoryType): boolean {
  if (category === 'MOVIES') return spec.movieGenreId !== null;
  if (category === 'SHOWS') return spec.tvGenreId !== null;
  return (
    Boolean(spec.isAnimeGenre) ||
    spec.name === 'Animation' ||
    ANIME_GENRES.some((g) => g.name.toLowerCase() === spec.name.toLowerCase())
  );
}

export function availableUnifiedGenresFor(selected: CategoryType[]): UnifiedGenreSpec[] {
  const active = selected.length === 0 ? ALL_BROWSE_CATEGORIES : selected;
  return SEARCH_GENRES.filter((spec) => active.some((cat) => supportsCategoryGenre(spec, cat)));
}

export function formatBrowseFilterLabels(
  genreOptions: GenreSpec[],
  selectedGenreIds: string[],
  selectedYears: number[]
): {
  unifiedLabel: string;
  genreLabel: string;
  yearLabel: string;
  hasGenre: boolean;
  hasYear: boolean;
  isFiltered: boolean;
} {
  const selectedGenres = genreOptions.filter((g) => selectedGenreIds.includes(String(g.id)));
  const sortedYears = Array.from(new Set(selectedYears)).sort((a, b) => b - a);
  const hasGenre = selectedGenres.length > 0;
  const hasYear = sortedYears.length > 0;

  const gText = !hasGenre
    ? ''
    : selectedGenres.length === 1
      ? selectedGenres[0]!.name
      : `${selectedGenres[0]!.name} +${selectedGenres.length - 1}`;
  const yText = !hasYear
    ? ''
    : sortedYears.length === 1
      ? String(sortedYears[0])
      : `${sortedYears[0]} +${sortedYears.length - 1}`;

  const unifiedLabel = hasGenre && hasYear
    ? `${gText} • ${yText}`
    : hasGenre
      ? gText
      : hasYear
        ? yText
        : 'Genre & Year';

  return {
    unifiedLabel,
    genreLabel: hasGenre ? gText : 'Genres',
    yearLabel: hasYear ? yText : 'Years',
    hasGenre,
    hasYear,
    isFiltered: hasGenre || hasYear
  };
}

export function getMediaItemUniqueKey(item: Pick<MediaItem, 'mediaType' | 'tmdbId' | 'aniListId' | 'id'>): string {
  const uniqueNum = item.tmdbId || item.aniListId || item.id;
  return `${String(item.mediaType).toUpperCase()}-${uniqueNum}`;
}

export function mergeUniqueMediaPage(
  previous: MediaItem[],
  incoming: MediaItem[],
  page: number
): {
  items: MediaItem[];
  addedCount: number;
  hasMore: boolean;
} {
  const base = page <= 1 ? [] : previous;
  const seen = new Set(base.map((item) => getMediaItemUniqueKey(item)));
  const merged = page <= 1 ? [] : [...previous];
  let addedCount = 0;

  for (const item of incoming) {
    const key = getMediaItemUniqueKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
    addedCount++;
  }

  // Stop auto-paging if server returns an empty page or stops yielding any unseen entries on page 2+.
  const hasMore = incoming.length > 0 && (page <= 1 || addedCount > 0);
  return {
    items: merged,
    addedCount,
    hasMore
  };
}

export function shouldTriggerScrollLoadMore(params: {
  itemCount: number;
  isLoadingInitial: boolean;
  isLoadingMore: boolean;
  hasMore: boolean;
  hasLoadMoreError: boolean;
  sentinelTopPx: number;
  viewportHeightPx: number;
  preloadMarginPx?: number;
}): boolean {
  const {
    itemCount,
    isLoadingInitial,
    isLoadingMore,
    hasMore,
    hasLoadMoreError,
    sentinelTopPx,
    viewportHeightPx,
    preloadMarginPx = 640
  } = params;
  if (itemCount <= 0 || isLoadingInitial || isLoadingMore || !hasMore || hasLoadMoreError) {
    return false;
  }
  return sentinelTopPx <= viewportHeightPx + preloadMarginPx;
}
