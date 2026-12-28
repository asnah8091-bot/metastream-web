import type { EpisodeItem, SeasonInfo } from '@metaserch/shared';

export interface AniListFranchiseNode {
  id: number;
  malId: number;
  format: string;
  episodes: number;
  durationMinutes: number;
  status: string;
  nextAiringEpisode: number;
  title: string;
  romajiTitle: string;
  airDate: string;
  sortYear: number;
  sortMonth: number;
  sortDay: number;
  posterUrl: string;
  backdropUrl: string;
  overview: string;
  sequelIds: number[];
}

const ALLOWED_FORMATS = new Set(['TV', 'TV_SHORT', 'MOVIE', 'OVA', 'ONA', 'SPECIAL']);
const FORMAT_WEIGHT: Record<string, number> = {
  TV: 0,
  TV_SHORT: 1,
  ONA: 2,
  MOVIE: 3,
  OVA: 4,
  SPECIAL: 5
};

function sortKeyFor(node: AniListFranchiseNode): number {
  const y = node.sortYear > 0 ? node.sortYear : 9999;
  const m = node.sortYear > 0 ? (node.sortMonth > 0 ? node.sortMonth : 12) : 12;
  const d = node.sortYear > 0 ? (node.sortDay > 0 ? node.sortDay : 28) : 31;
  return y * 10000 + m * 100 + d;
}

export function shouldKeepFranchiseNode(node: AniListFranchiseNode): boolean {
  if (node.id <= 0 || !node.title.trim()) return false;
  const fmt = node.format.toUpperCase();
  if (!ALLOWED_FORMATS.has(fmt)) return false;
  if (
    (fmt === 'OVA' || fmt === 'SPECIAL' || fmt === 'ONA' || fmt === 'TV_SHORT') &&
    node.durationMinutes >= 1 &&
    node.durationMinutes <= 3 &&
    node.episodes >= 1 &&
    node.episodes <= 6
  ) {
    return false;
  }
  return true;
}

export function daysBetweenIso(a: string, b: string): number {
  if (!a || !b || a.length < 4 || b.length < 4) return 99999;
  const norm = (s: string) =>
    s.length === 4 ? `${s}-01-01` : s.length === 7 ? `${s}-01` : s.slice(0, 10);
  const t1 = Date.parse(`${norm(a)}T00:00:00Z`);
  const t2 = Date.parse(`${norm(b)}T00:00:00Z`);
  if (!Number.isFinite(t1) || !Number.isFinite(t2)) return 99999;
  return Math.round((t2 - t1) / 86_400_000);
}

export function sortNodesChronologically(rawNodes: AniListFranchiseNode[]): AniListFranchiseNode[] {
  const seen = new Map<number, AniListFranchiseNode>();
  for (const n of rawNodes) {
    if (shouldKeepFranchiseNode(n) && !seen.has(n.id)) {
      seen.set(n.id, n);
    }
  }
  const filtered = [...seen.values()];
  if (filtered.length <= 1) return filtered;

  const byId = new Map(filtered.map((n) => [n.id, n]));
  const inDegree = new Map<number, number>();
  const adj = new Map<number, number[]>();
  for (const n of filtered) {
    inDegree.set(n.id, 0);
    adj.set(n.id, []);
  }

  for (const n of filtered) {
    for (const succId of n.sequelIds) {
      const succ = byId.get(succId);
      if (!succ || succ.id === n.id) continue;
      const nUnknown = n.sortYear <= 0;
      const sUnknown = succ.sortYear <= 0;
      const nKey = sortKeyFor(n);
      const sKey = sortKeyFor(succ);
      if (nUnknown || sUnknown || sKey >= nKey - 35) {
        adj.get(n.id)!.push(succ.id);
        inDegree.set(succ.id, (inDegree.get(succ.id) ?? 0) + 1);
      }
    }
  }

  const cmp = (a: AniListFranchiseNode, b: AniListFranchiseNode): number => {
    const diff = sortKeyFor(a) - sortKeyFor(b);
    if (diff !== 0) return diff;
    const wDiff = (FORMAT_WEIGHT[a.format.toUpperCase()] ?? 6) - (FORMAT_WEIGHT[b.format.toUpperCase()] ?? 6);
    if (wDiff !== 0) return wDiff;
    return a.id - b.id;
  };

  const ready: AniListFranchiseNode[] = [];
  for (const n of filtered) {
    if ((inDegree.get(n.id) ?? 0) === 0) ready.push(n);
  }
  ready.sort(cmp);

  const result: AniListFranchiseNode[] = [];
  const visited = new Set<number>();
  while (ready.length > 0) {
    const cur = ready.shift()!;
    if (visited.has(cur.id)) continue;
    visited.add(cur.id);
    result.push(cur);
    for (const nextId of adj.get(cur.id) ?? []) {
      const nextDeg = (inDegree.get(nextId) ?? 1) - 1;
      inDegree.set(nextId, nextDeg);
      if (nextDeg <= 0) {
        const nextNode = byId.get(nextId);
        if (nextNode) {
          ready.push(nextNode);
          ready.sort(cmp);
        }
      }
    }
  }

  if (result.length < filtered.length) {
    const leftover = filtered.filter((n) => !visited.has(n.id)).sort(cmp);
    result.push(...leftover);
  }
  return result;
}

function normalizeTitleForPrefix(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[:;~—–-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function abbreviate(text: string, maxLen: number): string {
  let clean = text.trim();
  if (clean.length > maxLen) {
    const slashHead = clean.split(' / ')[0]?.trim() ?? '';
    const dashHead = clean.split(' -')[0]?.trim() ?? '';
    if (slashHead.length >= 4 && slashHead.length <= maxLen) {
      clean = slashHead;
    } else if (dashHead.length >= 4 && dashHead.length <= maxLen) {
      clean = dashHead;
    } else {
      clean = `${clean.slice(0, maxLen - 1).replace(/[\s\-–—:/,]+$/, '')}.`;
    }
  }
  return clean;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function extractDistinctSubtitle(title: string, normBase: string, isMovie: boolean): string {
  let working = title.trim();
  const cleanWorking = normalizeTitleForPrefix(working);
  if (normBase && cleanWorking.startsWith(normBase) && working.length > normBase.length + 2) {
    const words = normBase.split(' ').filter(Boolean);
    if (words.length > 0) {
      const pat = words.map(escapeRegExp).join('\\s*[:;~—–\\-\\s]*\\s*');
      working = working.replace(new RegExp(`^${pat}\\s*[:;~—–\\-]*\\s*`, 'i'), '').trim();
    }
  }
  working = working
    .replace(/^the\s+movie\s*[:-–—]*\s*/i, '')
    .replace(/\s*[–—-]\s*the\s+movie\s*$/i, '')
    .replace(/^[-–—:\s]+|[-–—:\s]+$/g, '')
    .trim();

  if (working.length < 3) {
    return isMovie ? abbreviate(title.trim(), 24) : title.trim();
  }
  return working;
}

function parseTvSeasonLabel(title: string, currentOrdinal: number): { shortLabel: string; tvSeasonNumber: number; nextOrdinal: number } {
  const sMatch = /\bseason\s*(\d+)\b|\b(\d+)(?:st|nd|rd|th)\s+season\b/i.exec(title);
  const pMatch = /\b(?:part|cour)\s*(\d+)\b/i.exec(title);
  const explicitSeason = Number(sMatch?.[1] || sMatch?.[2] || 0) || null;
  const partNum = Number(pMatch?.[1] || 0) || (/\bkouhen\b/i.test(title) ? 2 : null);
  const isFinal = /final\s+season/i.test(title);

  if (explicitSeason) {
    const lbl = partNum && partNum > 1 ? `Season ${explicitSeason} Pt ${partNum}` : `Season ${explicitSeason}`;
    return { shortLabel: lbl, tvSeasonNumber: explicitSeason, nextOrdinal: Math.max(currentOrdinal, explicitSeason) };
  }
  if (partNum && partNum > 1 && currentOrdinal >= 1) {
    const base = isFinal ? 'Final Season' : `Season ${currentOrdinal}`;
    return { shortLabel: `${base} Pt ${partNum}`, tvSeasonNumber: currentOrdinal, nextOrdinal: currentOrdinal };
  }
  if (isFinal) {
    const nextOrd = currentOrdinal + 1;
    return { shortLabel: 'Final Season', tvSeasonNumber: nextOrd, nextOrdinal: nextOrd };
  }
  const nextOrd = currentOrdinal + 1;
  return { shortLabel: `Season ${nextOrd}`, tvSeasonNumber: nextOrd, nextOrdinal: nextOrd };
}

function findAlignedTmdbSeason(node: AniListFranchiseNode, tmdbReal: SeasonInfo[]): SeasonInfo | null {
  if (tmdbReal.length === 0 || !node.airDate) return null;
  let best: SeasonInfo | null = null;
  let bestDiff = Infinity;
  for (const s of tmdbReal) {
    if (!s.airDate) continue;
    const diff = Math.abs(daysBetweenIso(s.airDate, node.airDate));
    if (diff <= 45 && diff < bestDiff) {
      bestDiff = diff;
      best = s;
    }
  }
  return best;
}

function buildHybridContinuousTimeline(
  mainTv: AniListFranchiseNode,
  sorted: AniListFranchiseNode[],
  tmdbReal: SeasonInfo[],
  rootTitle: string,
  todayIso: string
): SeasonInfo[] {
  const normBase = normalizeTitleForPrefix(rootTitle);
  const todayYear = Number(todayIso.slice(0, 4)) || 9999;
  const combined: Array<{ sortDate: number; fmtOrder: number; season: SeasonInfo }> = [];

  for (const ts of tmdbReal) {
    const y = Number(ts.airDate.slice(0, 4)) || 9999;
    const m = Number(ts.airDate.slice(5, 7)) || 12;
    const d = Number(ts.airDate.slice(8, 10)) || 28;
    const epCount = ts.episodeCount;
    combined.push({
      sortDate: y * 10000 + m * 100 + d,
      fmtOrder: 0,
      season: {
        ...ts,
        entryTitle: rootTitle,
        entryFormat: 'TMDB_SEASON',
        aniListId: mainTv.id,
        malId: mainTv.malId,
        tvSeasonNumber: ts.seasonNumber,
        tmdbSeasonNumber: ts.seasonNumber,
        tmdbEpisodeStart: 1,
        shortLabel: `Season ${ts.seasonNumber}`,
        pillLabel: ts.isUpcoming
          ? `Season ${ts.seasonNumber} (Upcoming)`
          : epCount > 0
            ? `Season ${ts.seasonNumber} (${epCount} Ep)`
            : `Season ${ts.seasonNumber}`
      }
    });
  }

  for (const node of sorted) {
    if (node.id === mainTv.id) continue;
    const fmt = node.format.toUpperCase();
    const isUpcoming =
      node.status.toUpperCase() === 'NOT_YET_RELEASED' ||
      (node.airDate.length === 10 && node.airDate > todayIso) ||
      node.sortYear > todayYear;
    const yearStr = node.sortYear > 0 ? String(node.sortYear) : '';
    const epCount = fmt === 'MOVIE' ? 1 : Math.max(1, node.episodes || 1);
    const prefix = fmt === 'MOVIE' ? 'Movie' : fmt === 'OVA' ? 'OVA' : fmt === 'SPECIAL' ? 'Special' : 'Part';
    const sub = extractDistinctSubtitle(node.title, normBase, fmt === 'MOVIE');
    const shortLabel = `${prefix}: ${sub}`;
    const pillSub = abbreviate(sub, 18);
    const pillLabel = isUpcoming
      ? `${prefix}: ${pillSub} (Upcoming)`
      : epCount > 1
        ? `${prefix}: ${pillSub} (${epCount} Ep)`
        : yearStr
          ? `${prefix}: ${pillSub} (${yearStr})`
          : `${prefix}: ${pillSub}`;
    combined.push({
      sortDate: sortKeyFor(node),
      fmtOrder: 1,
      season: {
        id: node.id,
        seasonNumber: 0,
        name: node.title,
        episodeCount: epCount,
        airDate: node.airDate,
        posterUrl: node.posterUrl,
        backdropUrl: node.backdropUrl,
        overview: node.overview,
        durationMinutes: node.durationMinutes,
        isUpcoming,
        isAiring: node.status.toUpperCase() === 'RELEASING',
        pillLabel,
        shortLabel,
        entryTitle: node.title,
        entryFormat: fmt,
        aniListId: node.id,
        malId: node.malId,
        tvSeasonNumber: 0,
        tmdbSeasonNumber: 0,
        tmdbEpisodeStart: 0
      }
    });
  }

  combined.sort((a, b) => a.sortDate - b.sortDate || a.fmtOrder - b.fmtOrder);
  return combined.map((c, idx) => ({ ...c.season, seasonNumber: idx + 1 }));
}

export function buildChronologicalTimeline(
  rawNodes: AniListFranchiseNode[],
  tmdbSeasons: SeasonInfo[] = [],
  baseSeriesTitle: string = '',
  todayIso: string = new Date().toISOString().slice(0, 10)
): SeasonInfo[] {
  const sorted = sortNodesChronologically(rawNodes);
  if (sorted.length === 0) return [];

  const rootTitle = sorted.find((n) => n.format.toUpperCase() === 'TV')?.title ?? (baseSeriesTitle || sorted[0]!.title);
  const tvEntries = sorted.filter(
    (n) => n.format.toUpperCase() === 'TV' || (n.format.toUpperCase() === 'ONA' && n.episodes >= 10)
  );
  const tmdbReal = tmdbSeasons.filter((s) => s.seasonNumber >= 1).sort((a, b) => a.seasonNumber - b.seasonNumber);

  if (tvEntries.length === 1 && tmdbReal.length > 1 && tvEntries[0]!.episodes > tmdbReal[0]!.episodeCount + 12) {
    return buildHybridContinuousTimeline(tvEntries[0]!, sorted, tmdbReal, rootTitle, todayIso);
  }

  const todayYear = Number(todayIso.slice(0, 4)) || 9999;
  const normBase = normalizeTitleForPrefix(rootTitle);
  let tvOrdinal = 0;
  const cumPerTmdbSeason = new Map<number, number>();
  const fallbackSingleTmdb = tmdbReal.length === 1 ? tmdbReal[0]! : null;

  return sorted.map((node, idx) => {
    const timelineNum = idx + 1;
    const fmt = node.format.toUpperCase();
    const isUpcoming =
      node.status.toUpperCase() === 'NOT_YET_RELEASED' ||
      (node.airDate.length === 10 && node.airDate > todayIso) ||
      node.sortYear > todayYear;
    const isAiring = node.status.toUpperCase() === 'RELEASING';
    const yearStr = node.sortYear > 0 ? String(node.sortYear) : '';
    const epCount =
      fmt === 'MOVIE'
        ? 1
        : node.episodes > 0
          ? node.episodes
          : isAiring && node.nextAiringEpisode > 1
            ? node.nextAiringEpisode - 1
            : isAiring
              ? 12
              : isUpcoming
                ? 0
                : fmt === 'OVA' || fmt === 'SPECIAL'
                  ? 1
                  : 12;

    let tvSeasonNum = 0;
    let shortLabel = '';
    let pillLabel = '';

    if (fmt === 'MOVIE') {
      const sub = extractDistinctSubtitle(node.title, normBase, true);
      const pillSub = abbreviate(sub, 20);
      shortLabel = sub ? `Movie: ${sub}` : 'Movie';
      pillLabel = isUpcoming
        ? `Movie: ${pillSub} (Upcoming)`
        : yearStr
          ? `Movie: ${pillSub} (${yearStr})`
          : `Movie: ${pillSub}`;
    } else if (fmt === 'OVA' || fmt === 'SPECIAL') {
      const tag = fmt === 'OVA' ? 'OVA' : 'Special';
      const suffixPattern = fmt === 'OVA' ? /\s*\bova\b\s*$/i : /\s*\bspecial\b\s*$/i;
      const sub = extractDistinctSubtitle(node.title, normBase, false)
        .replace(suffixPattern, '')
        .replace(/[\-–—:\s]+$/, '')
        .trim();
      const pillSub = abbreviate(sub, 18);
      shortLabel = sub ? `${tag}: ${sub}` : tag;
      pillLabel = isUpcoming
        ? pillSub ? `${tag}: ${pillSub} (Upcoming)` : `${tag} (Upcoming)`
        : epCount > 1
          ? pillSub ? `${tag}: ${pillSub} (${epCount} Ep)` : `${tag} (${epCount} Ep)`
          : yearStr
            ? pillSub ? `${tag}: ${pillSub} (${yearStr})` : `${tag} (${yearStr})`
            : shortLabel;
    } else {
      const parsed = parseTvSeasonLabel(node.title, tvOrdinal);
      tvOrdinal = parsed.nextOrdinal;
      tvSeasonNum = parsed.tvSeasonNumber;
      shortLabel = parsed.shortLabel;
      pillLabel = isUpcoming
        ? epCount > 0
          ? `${shortLabel} (Upcoming • ${epCount} Ep)`
          : `${shortLabel} (Upcoming)`
        : epCount > 0
          ? `${shortLabel} (${epCount} Ep)`
          : shortLabel;
    }

    const matchedTmdb = findAlignedTmdbSeason(node, tmdbReal);
    const mappedTmdb = fmt === 'TV' || fmt === 'ONA' || fmt === 'TV_SHORT'
      ? matchedTmdb ?? fallbackSingleTmdb
      : null;
    const mappedTmdbSeasonNum = mappedTmdb?.seasonNumber ?? 0;
    let mappedEpStart = 0;
    if (mappedTmdbSeasonNum > 0) {
      const prevOffset = cumPerTmdbSeason.get(mappedTmdbSeasonNum) ?? 0;
      mappedEpStart = prevOffset + 1;
      cumPerTmdbSeason.set(mappedTmdbSeasonNum, prevOffset + Math.max(1, epCount));
    }

    return {
      id: node.id,
      seasonNumber: timelineNum,
      name: node.title,
      episodeCount: epCount,
      airDate: node.airDate,
      posterUrl: node.posterUrl,
      backdropUrl: node.backdropUrl,
      overview: node.overview,
      durationMinutes: node.durationMinutes,
      isUpcoming,
      isAiring,
      pillLabel,
      shortLabel,
      entryTitle: node.title,
      entryFormat: fmt,
      aniListId: node.id,
      malId: node.malId,
      tvSeasonNumber: tvSeasonNum,
      tmdbSeasonNumber: mappedTmdbSeasonNum,
      tmdbEpisodeStart: mappedEpStart
    };
  });
}

function findClosestStartEpisodeIndex(episodes: EpisodeItem[], targetAirDate: string): number {
  if (!targetAirDate || targetAirDate.length < 4) return -1;
  const targetFull =
    targetAirDate.length === 10 ? targetAirDate : targetAirDate.length === 7 ? `${targetAirDate}-01` : `${targetAirDate}-01-01`;
  let bestIdx = -1;
  let bestDiff = Infinity;
  for (let i = 0; i < episodes.length; i++) {
    const epDate = episodes[i]!.airDate;
    if (!epDate || epDate.length < 10) continue;
    const diff = Math.abs(daysBetweenIso(epDate, targetFull));
    if (diff <= 45 && diff < bestDiff) {
      bestDiff = diff;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function sliceTmdbEpisodesForEntry(params: {
  allRegularTmdbEpisodes: EpisodeItem[];
  specialTmdbEpisodes: EpisodeItem[];
  entry: SeasonInfo;
  nextTvAirDate: string;
  fallbackBackdrop: string;
  todayIso?: string;
}): EpisodeItem[] {
  const {
    allRegularTmdbEpisodes,
    specialTmdbEpisodes,
    entry,
    nextTvAirDate,
    fallbackBackdrop,
    todayIso = new Date().toISOString().slice(0, 10)
  } = params;
  const fmt = (entry.entryFormat || 'TV').toUpperCase();
  const count =
    fmt === 'MOVIE'
      ? 1
      : (entry.episodeCount || 0) > 0
        ? entry.episodeCount!
        : fmt === 'OVA' || fmt === 'SPECIAL' || entry.isUpcoming
          ? 1
          : 12;
  const defaultStill = entry.backdropUrl || entry.posterUrl || fallbackBackdrop;
  const entryIdBase = (entry.aniListId || entry.id || entry.seasonNumber) * 10000;

  const padTail = (existing: EpisodeItem[]): EpisodeItem[] => {
    if (existing.length >= count) return existing.slice(0, count);
    const out = [...existing];
    const isMovie = fmt === 'MOVIE';
    const baseUpcoming = Boolean(entry.isUpcoming || (entry.airDate.length === 10 && entry.airDate > todayIso));
    for (let epNum = existing.length + 1; epNum <= count; epNum++) {
      out.push({
        id: entryIdBase + epNum,
        seasonNumber: entry.seasonNumber,
        episodeNumber: epNum,
        name: isMovie ? entry.entryTitle || entry.name : `Episode ${epNum}`,
        overview:
          entry.overview ||
          (isMovie ? 'Feature film in release order' : `${entry.entryTitle || entry.name} - Episode ${epNum}`),
        stillUrl: defaultStill,
        airDate: epNum === 1 ? entry.airDate : '',
        runtime: entry.durationMinutes || (isMovie ? 90 : 24),
        isUpcoming: baseUpcoming
      });
    }
    return out;
  };

  if (fmt === 'MOVIE') {
    return padTail([]);
  }

  if (fmt === 'OVA' || fmt === 'SPECIAL') {
    if (specialTmdbEpisodes.length > 0 && entry.airDate.length >= 7) {
      const matched = specialTmdbEpisodes.filter(
        (ep) => ep.airDate.length === 10 && entry.airDate.length === 10 && Math.abs(daysBetweenIso(ep.airDate, entry.airDate)) <= 45
      );
      if (matched.length > 0) {
        return padTail(
          matched.slice(0, count).map((ep, idx) => ({
            ...ep,
            seasonNumber: entry.seasonNumber,
            episodeNumber: idx + 1,
            stillUrl: ep.stillUrl || defaultStill,
            isUpcoming: Boolean(entry.isUpcoming || (ep.airDate.length === 10 && ep.airDate > todayIso))
          }))
        );
      }
    }
    return padTail([]);
  }

  if (allRegularTmdbEpisodes.length > 0 && entry.airDate.length >= 4) {
    const startIdx = findClosestStartEpisodeIndex(allRegularTmdbEpisodes, entry.airDate);
    if (startIdx >= 0) {
      const sliced: EpisodeItem[] = [];
      for (let i = startIdx; i < allRegularTmdbEpisodes.length && sliced.length < count; i++) {
        const ep = allRegularTmdbEpisodes[i]!;
        if (
          nextTvAirDate.length === 10 &&
          ep.airDate.length === 10 &&
          entry.airDate.length === 10 &&
          daysBetweenIso(entry.airDate, nextTvAirDate) > 25 &&
          daysBetweenIso(nextTvAirDate, ep.airDate) >= -2
        ) {
          break;
        }
        sliced.push({
          ...ep,
          seasonNumber: entry.seasonNumber,
          episodeNumber: sliced.length + 1,
          stillUrl: ep.stillUrl || defaultStill,
          isUpcoming: Boolean(entry.isUpcoming || (ep.airDate.length === 10 && ep.airDate > todayIso))
        });
      }
      if (sliced.length > 0) {
        return padTail(sliced);
      }
    }
  }

  return padTail([]);
}
