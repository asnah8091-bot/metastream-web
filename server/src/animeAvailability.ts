export type AvailabilityStatus = 'PLAYABLE' | 'UNRELEASED' | 'NO_STREAM_CONFIRMED' | 'UNKNOWN';

export interface AnimeAvailabilityResult {
  status: AvailabilityStatus;
  hasSub: boolean | null;
  hasDub: boolean | null;
  availableEpisodes: number[];
  reason: string;
  checkedAtMs: number;
}

export interface AniPmProbe {
  available: boolean | null;
  hasSub: boolean | null;
  hasDub: boolean | null;
  episodes: number[];
}

const TTL_PLAYABLE_MS = 6 * 60 * 60 * 1000;
const TTL_NO_STREAM_MS = 48 * 60 * 60 * 1000;
const TTL_UNKNOWN_MS = 5 * 60 * 1000;

const availabilityCache = new Map<string, { expiresAt: number; result: AnimeAvailabilityResult }>();

export function parseAniPmBetaServerJson(body: string): AniPmProbe | null {
  const trimmed = body.trim();
  if (!trimmed.startsWith('{')) return null;
  try {
    const obj = JSON.parse(trimmed) as Record<string, unknown>;
    if (typeof obj.available !== 'boolean') return null;
    const episodes = Array.isArray(obj.episodes)
      ? obj.episodes.map((n) => Number(n)).filter((n) => Number.isFinite(n) && n > 0)
      : [];
    return {
      available: obj.available,
      hasSub: typeof obj.sub === 'boolean' ? obj.sub : null,
      hasDub: typeof obj.dub === 'boolean' ? obj.dub : null,
      episodes
    };
  } catch {
    return null;
  }
}

export function classifyAnimeAvailability(params: {
  malId: number;
  isUpcoming: boolean;
  hasTmdbMatch: boolean;
  hasAniZipData: boolean;
  aniPmAvailable: boolean | null;
  aniPmSub: boolean | null;
  aniPmDub: boolean | null;
  aniPmEpisodes: number[];
  vidRiftStatusCode: number | null;
  episode?: number;
  nowMs?: number;
}): AnimeAvailabilityResult {
  const nowMs = params.nowMs ?? Date.now();
  const targetEp = Math.max(1, Number(params.episode ?? 1) || 1);
  if (params.isUpcoming) {
    return {
      status: 'UNRELEASED',
      hasSub: params.aniPmSub,
      hasDub: params.aniPmDub,
      availableEpisodes: params.aniPmEpisodes,
      reason: 'Upcoming release',
      checkedAtMs: nowMs
    };
  }
  const aniPmHasSpecificEp = params.aniPmAvailable === true &&
    (params.aniPmEpisodes.length === 0 || params.aniPmEpisodes.includes(targetEp));
  const aniPmMissingSpecificEp = params.aniPmAvailable === true &&
    params.aniPmEpisodes.length > 0 && !params.aniPmEpisodes.includes(targetEp);

  if (aniPmHasSpecificEp || params.vidRiftStatusCode === 200) {
    return {
      status: 'PLAYABLE',
      hasSub: params.aniPmSub,
      hasDub: params.aniPmDub,
      availableEpisodes: params.aniPmEpisodes,
      reason: aniPmHasSpecificEp ? `Confirmed on AniPM (ep ${targetEp})` : `Confirmed on VidRift (ep ${targetEp})`,
      checkedAtMs: nowMs
    };
  }
  const vidRiftMissing = params.vidRiftStatusCode === 404 || params.vidRiftStatusCode === 410;
  if (aniPmMissingSpecificEp && vidRiftMissing) {
    return {
      status: 'NO_STREAM_CONFIRMED',
      hasSub: params.aniPmSub,
      hasDub: params.aniPmDub,
      availableEpisodes: params.aniPmEpisodes,
      reason: `Episode ${targetEp} missing on both AniPM and VidRift`,
      checkedAtMs: nowMs
    };
  }
  if (
    params.malId <= 0 &&
    !params.hasTmdbMatch &&
    !params.hasAniZipData &&
    params.aniPmAvailable === false &&
    vidRiftMissing
  ) {
    return {
      status: 'NO_STREAM_CONFIRMED',
      hasSub: false,
      hasDub: false,
      availableEpisodes: [],
      reason: 'Unmapped with no confirmed stream source',
      checkedAtMs: nowMs
    };
  }
  return {
    status: 'UNKNOWN',
    hasSub: params.aniPmSub,
    hasDub: params.aniPmDub,
    availableEpisodes: params.aniPmEpisodes,
    reason: 'Insufficient confirmation to block playback',
    checkedAtMs: nowMs
  };
}

function ttlFor(status: AvailabilityStatus): number {
  if (status === 'PLAYABLE' || status === 'UNRELEASED') return TTL_PLAYABLE_MS;
  if (status === 'NO_STREAM_CONFIRMED') return TTL_NO_STREAM_MS;
  return TTL_UNKNOWN_MS;
}

async function probeAniPm(aniListId: number): Promise<AniPmProbe | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    const res = await fetch(`https://anipm.pk/api/anime/beta-server/${aniListId}`, {
      cache: 'no-store',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36',
        Accept: 'application/json',
        'Cache-Control': 'no-store'
      },
      signal: controller.signal
    });
    if (!res.ok) return null;
    return parseAniPmBetaServerJson(await res.text());
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function probeVidRiftStatus(aniListId: number, episode: number): Promise<number | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    const res = await fetch(`https://embed.vidrift.net/embed/anilist/${aniListId}/${episode}`, {
      method: 'HEAD',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36'
      },
      signal: controller.signal
    });
    return res.status;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function checkAnimeAvailability(params: {
  aniListId: number;
  malId: number;
  isUpcoming: boolean;
  hasTmdbMatch: boolean;
  hasAniZipData: boolean;
  episode?: number;
}): Promise<AnimeAvailabilityResult> {
  const now = Date.now();
  const targetEp = Math.max(1, Number(params.episode ?? 1) || 1);
  if (params.isUpcoming) {
    return classifyAnimeAvailability({
      malId: params.malId,
      isUpcoming: true,
      hasTmdbMatch: params.hasTmdbMatch,
      hasAniZipData: params.hasAniZipData,
      aniPmAvailable: null,
      aniPmSub: null,
      aniPmDub: null,
      aniPmEpisodes: [],
      vidRiftStatusCode: null,
      episode: targetEp,
      nowMs: now
    });
  }
  if (!params.aniListId || params.aniListId <= 0) {
    return { status: 'UNKNOWN', hasSub: null, hasDub: null, availableEpisodes: [], reason: 'No AniList ID', checkedAtMs: now };
  }
  const cacheKey = `${params.aniListId}:${targetEp}:${params.malId}:${params.hasTmdbMatch ? 1 : 0}:${params.hasAniZipData ? 1 : 0}`;
  const cached = availabilityCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.result;
  }
  const [aniPmProbe, vidRiftStatusCode] = await Promise.all([
    probeAniPm(params.aniListId),
    probeVidRiftStatus(params.aniListId, targetEp)
  ]);
  const result = classifyAnimeAvailability({
    malId: params.malId,
    isUpcoming: false,
    hasTmdbMatch: params.hasTmdbMatch,
    hasAniZipData: params.hasAniZipData,
    aniPmAvailable: aniPmProbe?.available ?? null,
    aniPmSub: aniPmProbe?.hasSub ?? null,
    aniPmDub: aniPmProbe?.hasDub ?? null,
    aniPmEpisodes: aniPmProbe?.episodes ?? [],
    vidRiftStatusCode,
    episode: targetEp,
    nowMs: now
  });
  availabilityCache.set(cacheKey, { expiresAt: now + ttlFor(result.status), result });
  return result;
}

export async function checkAnimeAvailabilityBatch(
  items: Array<{ aniListId: number; malId?: number }>
): Promise<Record<number, { status: AvailabilityStatus; hasSub: boolean | null; hasDub: boolean | null }>> {
  const unique = items.filter((it) => Number(it.aniListId) > 0).slice(0, 12);
  const out: Record<number, { status: AvailabilityStatus; hasSub: boolean | null; hasDub: boolean | null }> = {};
  await Promise.all(
    unique.map(async (it) => {
      const res = await checkAnimeAvailability({
        aniListId: Number(it.aniListId),
        malId: Number(it.malId ?? 0) || 0,
        isUpcoming: false,
        hasTmdbMatch: false,
        hasAniZipData: false,
        episode: 1
      });
      out[Number(it.aniListId)] = { status: res.status, hasSub: res.hasSub, hasDub: res.hasDub };
    })
  );
  return out;
}
