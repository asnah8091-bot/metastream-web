import {
  PROFILE_AVATARS,
  RECOMMENDED_PROFILE_NAMES,
  dedupeWatchHistoryEntries,
  type CustomPlaylist,
  type EpisodeReminder,
  type MediaItem,
  type UserPreferencesState,
  type WatchHistoryEntry
} from '@metaserch/shared';
import type { StoreState } from '../state/store';

export interface CloudUserDocPayload {
  uid: string;
  email: string;
  displayName: string;
  avatarId: string;
  googleName: string;
  googlePhotoUrl: string;
  watchHistoryJson: string;
  watchedMapJson: string;
  watchLaterJson: string;
  favoritesJson: string;
  playlistsJson: string;
  remindersJson: string;
  preferencesJson: string;
  androidPrefsJson?: string;
  updatedAtMs: number;
}

export type WatchedProgressMap = Record<string, boolean | number>;

function mediaItemIdentity(item: Pick<MediaItem, 'tmdbId' | 'id' | 'mediaType' | 'aniListId' | 'title'>): string {
  if (item.aniListId && item.aniListId > 0 && (!item.tmdbId || item.tmdbId <= 0)) {
    return `ANILIST:${item.aniListId}`;
  }
  const numericId = item.tmdbId || item.id;
  if (numericId && numericId > 0) {
    return `${String(item.mediaType || 'MOVIE').toUpperCase()}:${numericId}`;
  }
  return `TITLE:${(item.title || '').trim().toLowerCase()}`;
}

export function clampJsonArray<T>(items: T[], maxBytes: number): string {
  let working = items.slice();
  let encoded = JSON.stringify(working);
  while (encoded.length > maxBytes && working.length > 0) {
    const nextLen = Math.max(0, Math.floor(working.length * 0.75) - (working.length === 1 ? 1 : 0));
    working = working.slice(0, nextLen);
    encoded = JSON.stringify(working);
  }
  if (encoded.length > maxBytes) return '[]';
  return encoded;
}

export function clampJsonObject(obj: Record<string, unknown>, maxBytes: number): string {
  const encoded = JSON.stringify(obj);
  if (encoded.length <= maxBytes) return encoded;
  const trimmed: Record<string, unknown> = {};
  for (const key of Object.keys(obj)) {
    trimmed[key] = obj[key];
    if (JSON.stringify(trimmed).length > maxBytes) {
      delete trimmed[key];
      break;
    }
  }
  return JSON.stringify(trimmed);
}

export function safeParseJson<T>(raw: string | undefined | null, fallback: T): T {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    const parsed = JSON.parse(raw) as T;
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

export function mergeMediaLists(local: MediaItem[], remote: MediaItem[], maxCount = 200): MediaItem[] {
  const seen = new Set<string>();
  const out: MediaItem[] = [];
  for (const item of [...local, ...remote]) {
    if (!item || typeof item.title !== 'string' || !item.title.trim()) continue;
    const key = mediaItemIdentity(item);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length >= maxCount) break;
  }
  return out;
}

export function mergePlaylists(local: CustomPlaylist[], remote: CustomPlaylist[], maxCount = 50): CustomPlaylist[] {
  const byId = new Map<string, CustomPlaylist>();
  for (const pl of [...remote, ...local]) {
    if (!pl || typeof pl.id !== 'string' || !pl.name) continue;
    const prev = byId.get(pl.id);
    if (!prev) {
      byId.set(pl.id, pl);
    } else {
      byId.set(pl.id, {
        ...prev,
        ...pl,
        items: mergeMediaLists(pl.items ?? [], prev.items ?? [], 100)
      });
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
    .slice(0, maxCount);
}

export function mergeRemindersList(local: EpisodeReminder[], remote: EpisodeReminder[], maxCount = 150): EpisodeReminder[] {
  const byId = new Map<string, EpisodeReminder>();
  for (const rem of [...remote, ...local]) {
    if (!rem || typeof rem.id !== 'string' || !rem.showTitle) continue;
    const prev = byId.get(rem.id);
    if (!prev || (rem.createdAt ?? 0) >= (prev.createdAt ?? 0)) {
      byId.set(rem.id, rem);
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
    .slice(0, maxCount);
}

export function normalizeRemoteWatchHistory(rawItems: unknown[]): WatchHistoryEntry[] {
  const out: WatchHistoryEntry[] = [];
  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object') continue;
    const rec = raw as Record<string, unknown>;
    const title = typeof rec.title === 'string' ? rec.title.trim() : '';
    if (!title) continue;
    const tmdbId = typeof rec.tmdbId === 'number' ? rec.tmdbId : 0;
    const aniListId = typeof rec.aniListId === 'number' ? rec.aniListId : undefined;
    const rawMediaId = typeof rec.mediaId === 'number' ? rec.mediaId : (tmdbId || aniListId || 0);
    const mediaTypeRaw = String(rec.mediaType ?? (rec.isAnime ? 'ANIME' : 'MOVIE')).toUpperCase();
    const mediaType: WatchHistoryEntry['mediaType'] =
      mediaTypeRaw === 'TV' || mediaTypeRaw === 'ANIME' ? mediaTypeRaw : 'MOVIE';
    const seasonNumber = Number(rec.seasonNumber ?? rec.season ?? 1) || 1;
    const episodeNumber = Number(rec.episodeNumber ?? rec.episode ?? 1) || 1;
    const positionMs = Number(rec.positionMs ?? rec.lastPositionMs ?? 0) || 0;
    const durationMs = Number(rec.durationMs ?? 0) || 0;
    const updatedAt = Number(rec.updatedAt ?? rec.lastWatchedTimestamp ?? Date.now()) || Date.now();
    out.push({
      mediaId: rawMediaId,
      mediaType,
      title,
      posterUrl: typeof rec.posterUrl === 'string' ? rec.posterUrl : '',
      backdropUrl: typeof rec.backdropUrl === 'string' ? rec.backdropUrl : '',
      seasonNumber,
      episodeNumber,
      episodeBadge: typeof rec.episodeBadge === 'string' ? rec.episodeBadge : undefined,
      episodeTitle: typeof rec.episodeTitle === 'string' ? rec.episodeTitle : undefined,
      positionMs,
      durationMs,
      updatedAt,
      serverName: typeof rec.serverName === 'string' ? rec.serverName : undefined,
      tmdbId,
      aniListId,
      malId: typeof rec.malId === 'number' ? rec.malId : undefined
    });
  }
  return dedupeWatchHistoryEntries(out).slice(0, 80);
}

export function watchedMapFromHistory(
  baseMap: WatchedProgressMap,
  history: WatchHistoryEntry[]
): WatchedProgressMap {
  const merged: WatchedProgressMap = { ...baseMap };
  for (const h of history) {
    const scope = h.tmdbId > 0 ? String(h.tmdbId) : h.aniListId && h.aniListId > 0 ? `anilist_${h.aniListId}` : '';
    if (!scope) continue;
    const s = h.seasonNumber > 0 ? h.seasonNumber : 1;
    const e = h.episodeNumber > 0 ? h.episodeNumber : 1;
    const posKey = `playback_pos_${scope}_s${s}_e${e}`;
    const durKey = `playback_dur_${scope}_s${s}_e${e}`;
    const finKey = `finished_ep_${scope}_s${s}_e${e}`;
    if (h.positionMs > Number(merged[posKey] ?? 0)) {
      merged[posKey] = h.positionMs;
    }
    if (h.durationMs > Number(merged[durKey] ?? 0)) {
      merged[durKey] = h.durationMs;
    }
    if (h.durationMs > 0 && h.positionMs / h.durationMs >= 0.88) {
      merged[finKey] = true;
    }
  }
  return merged;
}

export function mergeWatchedMaps(
  localMap: WatchedProgressMap,
  remoteMap: WatchedProgressMap
): WatchedProgressMap {
  const merged: WatchedProgressMap = { ...remoteMap };
  for (const [key, val] of Object.entries(localMap)) {
    if (typeof val === 'boolean') {
      if (val) merged[key] = true;
    } else if (typeof val === 'number' && Number.isFinite(val)) {
      const existing = merged[key];
      const prevNum = typeof existing === 'number' ? existing : 0;
      if (val > prevNum) merged[key] = val;
    }
  }
  return merged;
}

export function resolveSanitizedAvatarId(candidate?: string | null, hasExternalPhoto = false): string {
  const raw = (candidate ?? '').trim();
  if (!raw || raw === 'default') return 'default';
  if (raw === 'google') {
    return hasExternalPhoto ? 'google' : 'default';
  }
  if (raw === 'anilist' || raw === 'mal') {
    return raw;
  }
  if (PROFILE_AVATARS.some((a) => a.id === raw)) return raw.slice(0, 40);
  return 'default';
}

export function sanitizeDisplayName(candidate?: string | null): string {
  const trimmed = (candidate ?? '').trim().slice(0, 64);
  return trimmed || 'MetaStream Viewer';
}

export function buildRecommendedNames(
  googleName?: string | null,
  email?: string | null,
  extraNames: Array<string | null | undefined> = []
): string[] {
  const out: string[] = [];
  const candidates = [
    ...extraNames,
    googleName,
    (email ?? '').split('@')[0]
  ];
  for (const raw of candidates) {
    const clean = (raw ?? '').trim().slice(0, 64);
    if (clean && !out.some((n) => n.toLowerCase() === clean.toLowerCase())) {
      out.push(clean);
    }
  }
  for (const preset of RECOMMENDED_PROFILE_NAMES) {
    if (!out.some((n) => n.toLowerCase() === preset.toLowerCase())) {
      out.push(preset);
    }
  }
  return out;
}

export function mergeCloudAndLocalStore(args: {
  local: StoreState;
  localWatchedMap: WatchedProgressMap;
  remoteDoc: Partial<CloudUserDocPayload> | null;
  authName: string | null;
  authPhotoUrl: string | null;
  isFirstSignIn: boolean;
  preferLocalOverRemote?: boolean;
}): {
  mergedState: StoreState;
  mergedWatchedMap: WatchedProgressMap;
} {
  const { local, localWatchedMap, remoteDoc, authName, authPhotoUrl, isFirstSignIn, preferLocalOverRemote } = args;
  const hasGooglePhoto = Boolean(authPhotoUrl && /^https?:\/\//i.test(authPhotoUrl));

  const remoteHistory = normalizeRemoteWatchHistory(
    safeParseJson<unknown[]>(remoteDoc?.watchHistoryJson, [])
  );
  const remoteWatchLater = safeParseJson<MediaItem[]>(remoteDoc?.watchLaterJson, []);
  const remoteFavorites = safeParseJson<MediaItem[]>(remoteDoc?.favoritesJson, []);
  const remotePlaylists = safeParseJson<CustomPlaylist[]>(remoteDoc?.playlistsJson, []);
  const remoteReminders = safeParseJson<EpisodeReminder[]>(remoteDoc?.remindersJson, []);
  const remoteWatchedMap = safeParseJson<WatchedProgressMap>(remoteDoc?.watchedMapJson, {});
  const remotePrefs = safeParseJson<Partial<UserPreferencesState>>(remoteDoc?.preferencesJson, {});

  const mergedHistory = preferLocalOverRemote
    ? dedupeWatchHistoryEntries([...local.watchHistory, ...remoteHistory]).slice(0, 80)
    : dedupeWatchHistoryEntries([...remoteHistory, ...local.watchHistory]).slice(0, 80);

  const mergedWatchLater = mergeMediaLists(local.watchLater, Array.isArray(remoteWatchLater) ? remoteWatchLater : []);
  const mergedFavorites = mergeMediaLists(local.favorites, Array.isArray(remoteFavorites) ? remoteFavorites : []);
  const mergedPlaylists = mergePlaylists(local.playlists, Array.isArray(remotePlaylists) ? remotePlaylists : []);
  const mergedReminders = mergeRemindersList(local.reminders, Array.isArray(remoteReminders) ? remoteReminders : []);
  const mergedWatchedMap = watchedMapFromHistory(
    mergeWatchedMaps(localWatchedMap, remoteWatchedMap && typeof remoteWatchedMap === 'object' ? remoteWatchedMap : {}),
    mergedHistory
  );

  // Resolve displayName: prefer existing cloud custom name if local is still default, or auth Google name on initial sign-in.
  const localIsDefaultName = !local.displayName.trim() || local.displayName.trim() === 'MetaStream Viewer';
  const remoteName = (remoteDoc?.displayName ?? '').trim();
  const resolvedDisplayName = sanitizeDisplayName(
    preferLocalOverRemote && !localIsDefaultName
      ? local.displayName
      : !localIsDefaultName
        ? (remoteName && remoteName !== 'MetaStream Viewer' && !isFirstSignIn ? remoteName : local.displayName)
        : (remoteName && remoteName !== 'MetaStream Viewer' ? remoteName : authName || local.displayName)
  );

  const localAvatar = resolveSanitizedAvatarId(local.preferences.profileAvatarId, hasGooglePhoto);
  const remoteAvatar = resolveSanitizedAvatarId(remoteDoc?.avatarId, hasGooglePhoto);
  const resolvedAvatarId =
    localAvatar !== 'default'
      ? (preferLocalOverRemote ? localAvatar : (remoteAvatar !== 'default' && !isFirstSignIn ? remoteAvatar : localAvatar))
      : remoteAvatar !== 'default'
        ? remoteAvatar
        : hasGooglePhoto
          ? 'google'
          : 'default';

  const mergedPrefs: UserPreferencesState = {
    ...local.preferences,
    ...(preferLocalOverRemote ? {} : {
      region: remotePrefs.region || local.preferences.region,
      contentLanguage: remotePrefs.contentLanguage || local.preferences.contentLanguage,
      preferredServer: remotePrefs.preferredServer || local.preferences.preferredServer,
      preferredAnimeServer: remotePrefs.preferredAnimeServer || local.preferences.preferredAnimeServer,
      videoEnhanceMode: remotePrefs.videoEnhanceMode || local.preferences.videoEnhanceMode,
      sharpnessPercent: typeof remotePrefs.sharpnessPercent === 'number' ? remotePrefs.sharpnessPercent : local.preferences.sharpnessPercent,
      glowPercent: typeof remotePrefs.glowPercent === 'number' ? remotePrefs.glowPercent : local.preferences.glowPercent,
      contrastPercent: typeof remotePrefs.contrastPercent === 'number' ? remotePrefs.contrastPercent : local.preferences.contrastPercent,
      audioEnhanceMode: remotePrefs.audioEnhanceMode || local.preferences.audioEnhanceMode,
      subtitlePresetId: remotePrefs.subtitlePresetId || local.preferences.subtitlePresetId,
      subtitleSizeScale: typeof remotePrefs.subtitleSizeScale === 'number' ? remotePrefs.subtitleSizeScale : local.preferences.subtitleSizeScale,
      subtitleTextColor: remotePrefs.subtitleTextColor || local.preferences.subtitleTextColor,
      subtitleBgOpacity: remotePrefs.subtitleBgOpacity || local.preferences.subtitleBgOpacity,
      subtitlePosition: remotePrefs.subtitlePosition || local.preferences.subtitlePosition,
      subtitleEdgeStyle: remotePrefs.subtitleEdgeStyle || local.preferences.subtitleEdgeStyle,
      autoSkipIntro: typeof remotePrefs.autoSkipIntro === 'boolean' ? remotePrefs.autoSkipIntro : local.preferences.autoSkipIntro,
      autoPlayNext: typeof remotePrefs.autoPlayNext === 'boolean' ? remotePrefs.autoPlayNext : local.preferences.autoPlayNext,
      adultFilter: typeof remotePrefs.adultFilter === 'boolean' ? remotePrefs.adultFilter : local.preferences.adultFilter
    }),
    userId: local.preferences.userId,
    profileAvatarId: resolvedAvatarId
  };

  return {
    mergedState: {
      ...local,
      displayName: resolvedDisplayName,
      preferences: mergedPrefs,
      watchLater: mergedWatchLater,
      favorites: mergedFavorites,
      playlists: mergedPlaylists,
      watchHistory: mergedHistory,
      reminders: mergedReminders
    },
    mergedWatchedMap
  };
}
