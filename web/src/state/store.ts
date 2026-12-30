import { useSyncExternalStore } from 'react';
import {
  VIDEO_ENHANCE_PRESETS,
  dedupeWatchHistoryEntries,
  type AppStateBackup,
  type AudioEnhancePresetId,
  type CustomPlaylist,
  type EpisodeReminder,
  type MediaItem,
  type UserPreferencesState,
  type VideoEnhancePresetId,
  type WatchHistoryEntry
} from '@metaserch/shared';

const STORAGE_KEY = 'metaserch_pwa_state_v1';
const USER_ID_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

export interface StoreState {
  displayName: string;
  preferences: UserPreferencesState;
  watchLater: MediaItem[];
  favorites: MediaItem[];
  playlists: CustomPlaylist[];
  watchHistory: WatchHistoryEntry[];
  reminders: EpisodeReminder[];
  recentSearches: string[];
}

export function generateUserId(): string {
  const bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 8; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let code = 'MS-';
  for (let i = 0; i < 8; i++) {
    code += USER_ID_ALPHABET[bytes[i]! % USER_ID_ALPHABET.length];
  }
  return code;
}

function defaultPreferences(existingId?: string): UserPreferencesState {
  const fourK = VIDEO_ENHANCE_PRESETS.find((p) => p.id === 'OFF') ?? VIDEO_ENHANCE_PRESETS[0]!;
  return {
    userId: existingId && /^MS-[A-Z0-9]{8}$/.test(existingId) ? existingId : generateUserId(),
    region: 'IN',
    contentLanguage: 'HINDI',
    playbackMode: 'auto',
    preferredServer: '1337embed',
    preferredAnimeServer: '1337embed (AniList)',
    videoEnhanceMode: fourK.id,
    sharpnessPercent: fourK.defaultSharpnessPercent,
    glowPercent: fourK.defaultGlowPercent,
    contrastPercent: fourK.defaultContrastPercent,
    autoCrispOnLowQuality: true,
    audioEnhanceMode: 'OFF',
    subtitlePresetId: 'CLASSIC',
    subtitleSizeScale: 1,
    subtitleOffsetMs: 0,
    subtitleTextColor: 'DEFAULT',
    subtitleBgOpacity: 'DEFAULT',
    subtitlePosition: 'NORMAL',
    subtitleEdgeStyle: 'DEFAULT',
    profileAvatarId: 'default',
    autoSkipIntro: false,
    autoPlay: true,
    autoPlayNext: true,
    adultFilter: false
  };
}

function defaultState(): StoreState {
  return {
    displayName: 'MetaStream Viewer',
    preferences: defaultPreferences(),
    watchLater: [],
    favorites: [],
    playlists: [],
    watchHistory: [],
    reminders: [],
    recentSearches: []
  };
}

let cachedState: StoreState | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  for (const l of listeners) l();
}

export function resetStoreForTest(): void {
  cachedState = null;
}

export function loadStoreState(): StoreState {
  if (cachedState) return cachedState;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      cachedState = defaultState();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cachedState));
      return cachedState;
    }
    const parsed = JSON.parse(raw) as Partial<StoreState>;
    const prefs = defaultPreferences(parsed.preferences?.userId);
    const mergedPrefs = { ...prefs, ...(parsed.preferences ?? {}), userId: prefs.userId };
    // Migrate removed dead/bad-ad servers to active defaults
    const removedAnimeServers = new Set([
      'AnimeEmbed',
      'AnimeEmbed (Dub)',
      'Anixo Sora',
      'Anixo Sora (Dub)',
      'Anixo Zexy',
      'Anixo Zexy (Dub)',
      'Anixo Poko',
      'Anixo Poko (Dub)',
      'MegaPlay',
      'MegaPlay (Dub)'
    ]);
    if (mergedPrefs.preferredAnimeServer && removedAnimeServers.has(mergedPrefs.preferredAnimeServer)) {
      mergedPrefs.preferredAnimeServer = '1337embed (AniList)';
    }
    if (mergedPrefs.preferredServer === '2Embed') {
      mergedPrefs.preferredServer = '1337embed';
    }
    // One-time upgrade to zero-ad 1337embed default while keeping future manual picks intact.
    if (!localStorage.getItem('metastream_default_1337_v1')) {
      if (mergedPrefs.preferredServer === 'VidLink') mergedPrefs.preferredServer = '1337embed';
      if (mergedPrefs.preferredAnimeServer === 'AniPM (AniList)') mergedPrefs.preferredAnimeServer = '1337embed (AniList)';
      localStorage.setItem('metastream_default_1337_v1', '1');
    }
    cachedState = {
      displayName: typeof parsed.displayName === 'string' && parsed.displayName.trim() ? parsed.displayName.trim() : 'MetaStream Viewer',
      preferences: mergedPrefs,
      watchLater: Array.isArray(parsed.watchLater) ? parsed.watchLater : [],
      favorites: Array.isArray(parsed.favorites) ? parsed.favorites : [],
      playlists: Array.isArray(parsed.playlists) ? parsed.playlists : [],
      watchHistory: Array.isArray(parsed.watchHistory) ? dedupeWatchHistoryEntries(parsed.watchHistory) : [],
      reminders: Array.isArray(parsed.reminders) ? parsed.reminders : [],
      recentSearches: Array.isArray(parsed.recentSearches) ? parsed.recentSearches : []
    };
    return cachedState;
  } catch {
    cachedState = defaultState();
    return cachedState;
  }
}

export function saveStoreState(next: StoreState): StoreState {
  cachedState = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota warning here; offline downloads handle heavy media via IDB/OPFS
  }
  notify();
  return next;
}

export function updatePreferences(patch: Partial<UserPreferencesState>): StoreState {
  const cur = loadStoreState();
  return saveStoreState({
    ...cur,
    preferences: { ...cur.preferences, ...patch }
  });
}

export function applyVideoPreset(modeId: VideoEnhancePresetId): StoreState {
  const preset = VIDEO_ENHANCE_PRESETS.find((p) => p.id === modeId) ?? VIDEO_ENHANCE_PRESETS[0]!;
  return updatePreferences({
    videoEnhanceMode: preset.id,
    sharpnessPercent: preset.defaultSharpnessPercent,
    glowPercent: preset.defaultGlowPercent,
    contrastPercent: preset.defaultContrastPercent
  });
}

export function applyAudioPreset(modeId: AudioEnhancePresetId): StoreState {
  return updatePreferences({ audioEnhanceMode: modeId });
}

function itemKey(item: Pick<MediaItem, 'tmdbId' | 'id' | 'mediaType'>): string {
  const id = item.tmdbId || item.id;
  return `${String(item.mediaType).toUpperCase()}:${id}`;
}

export function isInWatchLater(item: Pick<MediaItem, 'tmdbId' | 'id' | 'mediaType'>): boolean {
  const key = itemKey(item);
  return loadStoreState().watchLater.some((x) => itemKey(x) === key);
}

export function toggleWatchLaterItem(item: MediaItem): StoreState {
  const cur = loadStoreState();
  const key = itemKey(item);
  const exists = cur.watchLater.some((x) => itemKey(x) === key);
  return saveStoreState({
    ...cur,
    watchLater: exists
      ? cur.watchLater.filter((x) => itemKey(x) !== key)
      : [item, ...cur.watchLater]
  });
}

export function isFavoriteItem(item: Pick<MediaItem, 'tmdbId' | 'id' | 'mediaType'>): boolean {
  const key = itemKey(item);
  return loadStoreState().favorites.some((x) => itemKey(x) === key);
}

export function toggleFavoriteItem(item: MediaItem): StoreState {
  const cur = loadStoreState();
  const key = itemKey(item);
  const exists = cur.favorites.some((x) => itemKey(x) === key);
  return saveStoreState({
    ...cur,
    favorites: exists
      ? cur.favorites.filter((x) => itemKey(x) !== key)
      : [item, ...cur.favorites]
  });
}

export function createPlaylist(name: string): StoreState {
  const trimmed = name.trim();
  if (!trimmed) return loadStoreState();
  const cur = loadStoreState();
  const playlist: CustomPlaylist = {
    id: `pl_${Date.now()}`,
    name: trimmed,
    items: [],
    createdAt: Date.now()
  };
  return saveStoreState({ ...cur, playlists: [playlist, ...cur.playlists] });
}

export function addItemToPlaylist(playlistId: string, item: MediaItem): StoreState {
  const cur = loadStoreState();
  const key = itemKey(item);
  return saveStoreState({
    ...cur,
    playlists: cur.playlists.map((pl) => {
      if (pl.id !== playlistId) return pl;
      if (pl.items.some((x) => itemKey(x) === key)) return pl;
      return { ...pl, items: [item, ...pl.items] };
    })
  });
}

export function deletePlaylist(playlistId: string): StoreState {
  const cur = loadStoreState();
  return saveStoreState({
    ...cur,
    playlists: cur.playlists.filter((pl) => pl.id !== playlistId)
  });
}

export function setDisplayName(name: string): StoreState {
  const cur = loadStoreState();
  return saveStoreState({
    ...cur,
    displayName: name.trim() || 'MetaStream Viewer'
  });
}

export function addRecentSearch(query: string): StoreState {
  const q = query.trim();
  if (q.length < 2) return loadStoreState();
  const cur = loadStoreState();
  const next = [q, ...cur.recentSearches.filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, 12);
  return saveStoreState({ ...cur, recentSearches: next });
}

export function clearRecentSearches(): StoreState {
  const cur = loadStoreState();
  return saveStoreState({ ...cur, recentSearches: [] });
}

export function upsertWatchHistory(entry: WatchHistoryEntry): StoreState {
  const cur = loadStoreState();
  return saveStoreState({
    ...cur,
    watchHistory: dedupeWatchHistoryEntries([entry, ...cur.watchHistory]).slice(0, 80)
  });
}

export function toggleReminder(reminder: EpisodeReminder): { state: StoreState; added: boolean } {
  const cur = loadStoreState();
  const exists = cur.reminders.some((r) => r.id === reminder.id);
  const next = saveStoreState({
    ...cur,
    reminders: exists
      ? cur.reminders.filter((r) => r.id !== reminder.id)
      : [reminder, ...cur.reminders]
  });
  return { state: next, added: !exists };
}

export function exportAppBackupJson(): string {
  const cur = loadStoreState();
  const payload: AppStateBackup = {
    version: 1,
    exportedAt: new Date().toISOString(),
    ...cur
  };
  return JSON.stringify(payload, null, 2);
}

export function importAppBackupJson(rawJson: string): StoreState {
  const parsed = JSON.parse(rawJson) as Partial<AppStateBackup>;
  if (!parsed || typeof parsed !== 'object' || !parsed.preferences) {
    throw new Error('Invalid MetaSerch backup file format');
  }
  const defaults = defaultPreferences(parsed.preferences.userId);
  const next: StoreState = {
    displayName: typeof (parsed as Partial<StoreState>).displayName === 'string'
      ? (parsed as Partial<StoreState>).displayName!.trim() || 'MetaStream Viewer'
      : 'MetaStream Viewer',
    preferences: { ...defaults, ...parsed.preferences, userId: defaults.userId },
    watchLater: Array.isArray(parsed.watchLater) ? parsed.watchLater : [],
    favorites: Array.isArray(parsed.favorites) ? parsed.favorites : [],
    playlists: Array.isArray(parsed.playlists) ? parsed.playlists : [],
    watchHistory: Array.isArray(parsed.watchHistory) ? dedupeWatchHistoryEntries(parsed.watchHistory) : [],
    reminders: Array.isArray(parsed.reminders) ? parsed.reminders : [],
    recentSearches: Array.isArray((parsed as Partial<StoreState>).recentSearches)
      ? (parsed as Partial<StoreState>).recentSearches!
      : []
  };
  return saveStoreState(next);
}

export function subscribeStore(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useAppStore(): StoreState {
  return useSyncExternalStore(subscribeStore, loadStoreState, loadStoreState);
}
