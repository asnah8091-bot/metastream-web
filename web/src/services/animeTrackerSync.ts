import { getValue, fetchAndActivate } from 'firebase/remote-config';
import { useSyncExternalStore } from 'react';
import {
  dedupeWatchHistoryEntries,
  type MediaItem,
  type WatchHistoryEntry
} from '@metaserch/shared';
import {
  loadStoreState,
  saveStoreState,
  subscribeStore,
  type StoreState
} from '../state/store';
import { mergeMediaLists, type WatchedProgressMap } from './cloudSyncMerge';
import { getFirebaseRemoteConfig } from './firebaseClient';

const TRACKER_SESSIONS_KEY = 'metaserch_tracker_sessions_v1';
const TRACKER_CLIENT_IDS_KEY = 'metaserch_tracker_client_ids_v1';
const PKCE_PENDING_KEY = 'metaserch_mal_pkce_pending_v1';
const WATCHED_MAP_KEY = 'metaserch_watched_map_v1';
const LAST_PUSHED_SIG_KEY = 'metaserch_tracker_pushed_sig_v1';
const ANILIST_GQL_URL = 'https://graphql.anilist.co';
const OFFICIAL_WEB_ORIGIN = 'https://metastream-web.vercel.app';

export interface TrackerClientConfig {
  anilistClientId: string;
  malClientId: string;
  anilistRedirectUri: string;
  malRedirectUri: string;
}

export interface TrackerAccountSession {
  userId: string;
  username: string;
  avatarUrl: string | null;
  accessToken: string;
  refreshToken?: string;
  expiresAtMs?: number;
  clientIdUsed?: string;
  lastSyncedAt?: number;
}

export interface AnimeTrackerSnapshot {
  anilist: TrackerAccountSession | null;
  mal: TrackerAccountSession | null;
  config: TrackerClientConfig;
  syncing: boolean;
  statusMessage: string | null;
  errorMessage: string | null;
}

interface StoredSessions {
  anilist?: TrackerAccountSession | null;
  mal?: TrackerAccountSession | null;
}

let initStarted = false;
let applyingSync = false;
let pushTimer: number | null = null;
let serverConfigCache: Partial<TrackerClientConfig> = {};
const listeners = new Set<() => void>();
let snapshot: AnimeTrackerSnapshot = {
  anilist: loadStoredSessions().anilist ?? null,
  mal: loadStoredSessions().mal ?? null,
  config: buildMergedClientConfig(),
  syncing: false,
  statusMessage: null,
  errorMessage: null
};

function notify(): void {
  for (const l of listeners) l();
}

function patchSnapshot(patch: Partial<AnimeTrackerSnapshot>): void {
  snapshot = { ...snapshot, ...patch };
  notify();
}

export function subscribeAnimeTrackers(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useAnimeTrackerState(): AnimeTrackerSnapshot {
  return useSyncExternalStore(subscribeAnimeTrackers, () => snapshot, () => snapshot);
}

export function getAnimeTrackerSnapshot(): AnimeTrackerSnapshot {
  return snapshot;
}

function loadStoredSessions(): StoredSessions {
  try {
    const raw = localStorage.getItem(TRACKER_SESSIONS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as StoredSessions;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveStoredSessions(next: StoredSessions): void {
  try {
    localStorage.setItem(TRACKER_SESSIONS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  patchSnapshot({
    anilist: next.anilist ?? null,
    mal: next.mal ?? null
  });
}

function loadLocalClientOverrides(): Partial<TrackerClientConfig> {
  try {
    const raw = localStorage.getItem(TRACKER_CLIENT_IDS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<TrackerClientConfig>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveTrackerClientOverrides(patch: Partial<TrackerClientConfig>): TrackerClientConfig {
  const prev = loadLocalClientOverrides();
  const next = {
    ...prev,
    ...(patch.anilistClientId !== undefined ? { anilistClientId: patch.anilistClientId.trim() } : {}),
    ...(patch.malClientId !== undefined ? { malClientId: patch.malClientId.trim() } : {})
  };
  try {
    localStorage.setItem(TRACKER_CLIENT_IDS_KEY, JSON.stringify(next));
  } catch {
    // Ignore
  }
  const merged = buildMergedClientConfig();
  patchSnapshot({ config: merged, errorMessage: null });
  return merged;
}

function buildMergedClientConfig(): TrackerClientConfig {
  const local = loadLocalClientOverrides();
  return {
    anilistClientId: (local.anilistClientId || serverConfigCache.anilistClientId || '').trim(),
    malClientId: (local.malClientId || serverConfigCache.malClientId || '').trim(),
    anilistRedirectUri:
      (serverConfigCache.anilistRedirectUri || `${OFFICIAL_WEB_ORIGIN}/oauth/anilist`).trim(),
    malRedirectUri:
      (serverConfigCache.malRedirectUri || `${OFFICIAL_WEB_ORIGIN}/oauth/mal`).trim()
  };
}

export async function refreshTrackerClientConfig(): Promise<TrackerClientConfig> {
  const nextCache: Partial<TrackerClientConfig> = { ...serverConfigCache };
  try {
    const res = await fetch('/api/tracker/config');
    if (res.ok) {
      const data = (await res.json()) as Partial<TrackerClientConfig>;
      if (data.anilistClientId) nextCache.anilistClientId = data.anilistClientId.trim();
      if (data.malClientId) nextCache.malClientId = data.malClientId.trim();
      if (data.anilistRedirectUri) nextCache.anilistRedirectUri = data.anilistRedirectUri.trim();
      if (data.malRedirectUri) nextCache.malRedirectUri = data.malRedirectUri.trim();
    }
  } catch {
    // Fallback to Remote Config below
  }

  try {
    const rc = getFirebaseRemoteConfig();
    await fetchAndActivate(rc);
    const unifiedRaw = getValue(rc, 'metastream').asString();
    if (unifiedRaw) {
      const parsed = JSON.parse(unifiedRaw) as Record<string, unknown>;
      if (!nextCache.anilistClientId && typeof parsed.anilist_client_id === 'string' && parsed.anilist_client_id.trim()) {
        nextCache.anilistClientId = parsed.anilist_client_id.trim();
      }
      if (!nextCache.malClientId && typeof parsed.mal_client_id === 'string' && parsed.mal_client_id.trim()) {
        nextCache.malClientId = parsed.mal_client_id.trim();
      }
      if (typeof parsed.anilist_redirect_uri === 'string' && parsed.anilist_redirect_uri.trim()) {
        nextCache.anilistRedirectUri = parsed.anilist_redirect_uri.trim();
      }
      if (typeof parsed.mal_redirect_uri === 'string' && parsed.mal_redirect_uri.trim()) {
        nextCache.malRedirectUri = parsed.mal_redirect_uri.trim();
      }
    }
  } catch {
    // Remote config offline / unconfigured
  }

  serverConfigCache = nextCache;
  const merged = buildMergedClientConfig();
  patchSnapshot({ config: merged });
  return merged;
}

export function buildAniListAuthorizeUrl(clientId: string, stateOrigin?: string): string {
  const params = new URLSearchParams({
    client_id: clientId.trim(),
    response_type: 'token'
  });
  if (stateOrigin) {
    params.set('state', `web:${stateOrigin}`);
  }
  return `https://anilist.co/api/v2/oauth/authorize?${params.toString()}`;
}

export function generatePkceVerifier(length = 64): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let out = '';
  for (let i = 0; i < length; i++) {
    out += alphabet[bytes[i]! % alphabet.length];
  }
  return out;
}

export function buildMalAuthorizeUrl(args: {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  state: string;
}): string {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: args.clientId.trim(),
    code_challenge: args.codeChallenge,
    code_challenge_method: 'plain',
    redirect_uri: args.redirectUri,
    state: args.state
  });
  return `https://myanimelist.net/v1/oauth2/authorize?${params.toString()}`;
}

export function parseAniListFragmentToken(hashStr: string): {
  accessToken: string;
  expiresInSec: number;
  state: string;
} | null {
  const clean = hashStr.replace(/^#/, '').trim();
  if (!clean) return null;
  const params = new URLSearchParams(clean);
  const accessToken = (params.get('access_token') ?? '').trim();
  if (!accessToken) return null;
  const expiresInSec = Number.parseInt(params.get('expires_in') ?? '31536000', 10) || 31536000;
  const state = (params.get('state') ?? '').trim();
  return { accessToken, expiresInSec, state };
}

function loadWatchedMap(): WatchedProgressMap {
  try {
    const raw = localStorage.getItem(WATCHED_MAP_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as WatchedProgressMap) : {};
  } catch {
    return {};
  }
}

function saveWatchedMap(map: WatchedProgressMap): void {
  try {
    localStorage.setItem(WATCHED_MAP_KEY, JSON.stringify(map));
  } catch {
    // Ignore
  }
}

function adoptRecommendedTrackerIdentity(username: string, avatarIdChoice: 'anilist' | 'mal', hasPhoto: boolean): void {
  const cur = loadStoreState();
  const isDefaultName = !cur.displayName.trim() || cur.displayName.trim() === 'MetaStream Viewer';
  const curAvatar = cur.preferences.profileAvatarId ?? 'default';
  const isDefaultAvatar = curAvatar === 'default' || !curAvatar;

  if (!isDefaultName && !isDefaultAvatar) return;

  applyingSync = true;
  try {
    saveStoreState({
      ...cur,
      displayName: isDefaultName && username.trim() ? username.trim().slice(0, 64) : cur.displayName,
      preferences: {
        ...cur.preferences,
        profileAvatarId: isDefaultAvatar && hasPhoto ? avatarIdChoice : cur.preferences.profileAvatarId
      }
    });
  } finally {
    applyingSync = false;
  }
}

async function fetchAniListViewer(accessToken: string): Promise<{
  id: number;
  name: string;
  avatarUrl: string | null;
}> {
  const query = `
    query {
      Viewer {
        id
        name
        avatar { large medium }
      }
    }
  `;
  const res = await fetch(ANILIST_GQL_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`
    },
    body: JSON.stringify({ query })
  });
  if (!res.ok) throw new Error(`AniList Viewer failed (${res.status})`);
  const json = (await res.json()) as {
    data?: { Viewer?: { id?: number; name?: string; avatar?: { large?: string; medium?: string } } };
    errors?: Array<{ message?: string }>;
  };
  const v = json.data?.Viewer;
  if (!v?.id || !v.name) {
    throw new Error(json.errors?.[0]?.message || 'Could not read AniList account profile.');
  }
  return {
    id: v.id,
    name: v.name,
    avatarUrl: v.avatar?.large || v.avatar?.medium || null
  };
}

export async function completeAniListToken(accessToken: string, expiresInSec = 31536000): Promise<TrackerAccountSession> {
  patchSnapshot({ syncing: true, errorMessage: null, statusMessage: 'Connecting AniList account...' });
  try {
    const viewer = await fetchAniListViewer(accessToken);
    const session: TrackerAccountSession = {
      userId: String(viewer.id),
      username: viewer.name,
      avatarUrl: viewer.avatarUrl,
      accessToken,
      expiresAtMs: Date.now() + expiresInSec * 1000,
      lastSyncedAt: Date.now()
    };
    const prev = loadStoredSessions();
    saveStoredSessions({ ...prev, anilist: session });
    adoptRecommendedTrackerIdentity(viewer.name, 'anilist', Boolean(viewer.avatarUrl));
    await syncAniListLists();
    return session;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'AniList sign-in failed';
    patchSnapshot({ syncing: false, errorMessage: msg });
    throw err;
  }
}

export async function completeMalAuthorizationCode(
  code: string,
  state?: string
): Promise<TrackerAccountSession> {
  patchSnapshot({ syncing: true, errorMessage: null, statusMessage: 'Connecting MyAnimeList account...' });
  try {
    const pendingRaw = localStorage.getItem(PKCE_PENDING_KEY);
    const pending = pendingRaw
      ? (JSON.parse(pendingRaw) as { verifier: string; clientId: string; redirectUri: string; state?: string })
      : null;
    if (!pending?.verifier || (state && pending.state && state !== pending.state)) {
      throw new Error('MyAnimeList verification session expired. Please try again.');
    }
    localStorage.removeItem(PKCE_PENDING_KEY);

    const tokenRes = await fetch('/api/tracker/mal/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        grantType: 'authorization_code',
        code,
        codeVerifier: pending.verifier,
        redirectUri: pending.redirectUri,
        clientId: pending.clientId
      })
    });
    const tokenJson = (await tokenRes.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      error?: string;
      message?: string;
    };
    if (!tokenRes.ok || !tokenJson.access_token) {
      throw new Error(tokenJson.message || tokenJson.error || 'MyAnimeList token exchange failed.');
    }

    const meRes = await fetch('/api/tracker/mal/me', {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` }
    });
    if (!meRes.ok) {
      throw new Error(`MyAnimeList profile failed (${meRes.status})`);
    }
    const me = (await meRes.json()) as { id?: number; name?: string; picture?: string };
    if (!me.id || !me.name) {
      throw new Error('Could not read MyAnimeList profile.');
    }

    const session: TrackerAccountSession = {
      userId: String(me.id),
      username: me.name,
      avatarUrl: me.picture ?? null,
      accessToken: tokenJson.access_token,
      refreshToken: tokenJson.refresh_token,
      expiresAtMs: Date.now() + (tokenJson.expires_in ?? 2678400) * 1000,
      clientIdUsed: pending.clientId,
      lastSyncedAt: Date.now()
    };
    const prev = loadStoredSessions();
    saveStoredSessions({ ...prev, mal: session });
    adoptRecommendedTrackerIdentity(me.name, 'mal', Boolean(me.picture));
    await syncMalLists();
    return session;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'MyAnimeList sign-in failed';
    patchSnapshot({ syncing: false, errorMessage: msg });
    throw err;
  }
}

export async function startAniListOAuth(): Promise<'popup' | 'redirect' | 'missing_client'> {
  const cfg = await refreshTrackerClientConfig();
  if (!cfg.anilistClientId) {
    patchSnapshot({
      errorMessage: 'AniList Client ID is not configured yet. Enter your Client ID or add it in Firebase Remote Config / Vercel env.'
    });
    return 'missing_client';
  }
  const url = buildAniListAuthorizeUrl(cfg.anilistClientId, window.location.origin);
  const w = 520;
  const h = 680;
  const left = Math.round(window.screenX + (window.outerWidth - w) / 2);
  const top = Math.round(window.screenY + (window.outerHeight - h) / 2);
  const popup = window.open(url, 'metastream_anilist_oauth', `width=${w},height=${h},left=${left},top=${top}`);
  if (popup) return 'popup';
  window.location.href = url;
  return 'redirect';
}

export async function startMalOAuth(): Promise<'popup' | 'redirect' | 'missing_client'> {
  const cfg = await refreshTrackerClientConfig();
  if (!cfg.malClientId) {
    patchSnapshot({
      errorMessage: 'MyAnimeList Client ID is not configured yet. Enter your Client ID or add it in Firebase Remote Config / Vercel env.'
    });
    return 'missing_client';
  }
  const verifier = generatePkceVerifier(64);
  const state = `web:${window.location.origin}|${generatePkceVerifier(16)}`;
  localStorage.setItem(
    PKCE_PENDING_KEY,
    JSON.stringify({
      verifier,
      clientId: cfg.malClientId,
      redirectUri: cfg.malRedirectUri,
      state
    })
  );
  const url = buildMalAuthorizeUrl({
    clientId: cfg.malClientId,
    redirectUri: cfg.malRedirectUri,
    codeChallenge: verifier,
    state
  });
  const w = 520;
  const h = 680;
  const left = Math.round(window.screenX + (window.outerWidth - w) / 2);
  const top = Math.round(window.screenY + (window.outerHeight - h) / 2);
  const popup = window.open(url, 'metastream_mal_oauth', `width=${w},height=${h},left=${left},top=${top}`);
  if (popup) return 'popup';
  window.location.href = url;
  return 'redirect';
}

export function disconnectTrackerAccount(provider: 'anilist' | 'mal'): void {
  const prev = loadStoredSessions();
  saveStoredSessions({
    ...prev,
    [provider]: null
  });
  patchSnapshot({
    statusMessage: `${provider === 'anilist' ? 'AniList' : 'MyAnimeList'} disconnected.`
  });
}

export interface AniListCollectionEntry {
  status?: string;
  progress?: number;
  updatedAt?: number;
  media?: {
    id?: number;
    idMal?: number;
    episodes?: number;
    title?: { english?: string; romaji?: string; native?: string };
    coverImage?: { extraLarge?: string; large?: string };
    bannerImage?: string;
    description?: string;
    averageScore?: number;
    genres?: string[];
    seasonYear?: number;
  };
}

export function normalizeAniListCollection(lists: Array<{ status?: string; entries?: AniListCollectionEntry[] }>): {
  history: WatchHistoryEntry[];
  watchLater: MediaItem[];
  finishedKeys: string[];
} {
  const history: WatchHistoryEntry[] = [];
  const watchLater: MediaItem[] = [];
  const finishedKeys: string[] = [];

  for (const group of lists) {
    const groupStatus = (group.status ?? '').toUpperCase();
    for (const entry of group.entries ?? []) {
      const m = entry.media;
      if (!m?.id) continue;
      const title = m.title?.english || m.title?.romaji || m.title?.native || `Anime ${m.id}`;
      const posterUrl = m.coverImage?.extraLarge || m.coverImage?.large || '';
      const backdropUrl = m.bannerImage || posterUrl;
      const item: MediaItem = {
        id: m.id,
        tmdbId: 0,
        aniListId: m.id,
        malId: m.idMal,
        title,
        overview: (m.description ?? '').replace(/<[^>]+>/g, '').slice(0, 400),
        posterUrl,
        backdropUrl,
        releaseDate: m.seasonYear ? `${m.seasonYear}-01-01` : '',
        voteAverage: m.averageScore ? Number((m.averageScore / 10).toFixed(1)) : 0,
        voteCount: 0,
        mediaType: 'ANIME',
        genres: ['Anime', ...(m.genres ?? [])],
        popularity: 0
      };
      const entryStatus = (entry.status ?? groupStatus).toUpperCase();
      const prog = Math.max(0, entry.progress ?? 0);
      const updatedMs = (entry.updatedAt ?? 0) > 0 ? entry.updatedAt! * 1000 : Date.now();

      if (entryStatus === 'PLANNING') {
        watchLater.push(item);
      } else if (entryStatus === 'CURRENT' || (entryStatus === 'COMPLETED' && prog > 0)) {
        for (let ep = 1; ep <= Math.min(prog, 200); ep++) {
          finishedKeys.push(`finished_ep_anilist_${m.id}_s1_e${ep}`);
        }
        if (entryStatus === 'CURRENT') {
          history.push({
            mediaId: m.id,
            tmdbId: 0,
            aniListId: m.id,
            malId: m.idMal,
            mediaType: 'ANIME',
            title,
            posterUrl,
            backdropUrl,
            seasonNumber: 1,
            episodeNumber: Math.max(1, prog + 1),
            positionMs: 0,
            durationMs: 0,
            updatedAt: updatedMs
          });
        }
      }
    }
  }
  return { history, watchLater, finishedKeys };
}

export interface MalListItemNode {
  node?: {
    id?: number;
    title?: string;
    main_picture?: { large?: string; medium?: string };
    synopsis?: string;
    mean?: number;
    num_episodes?: number;
    start_date?: string;
    genres?: Array<{ name?: string }>;
  };
  list_status?: {
    status?: string;
    num_episodes_watched?: number;
    updated_at?: string;
  };
}

export function normalizeMalListItems(rows: MalListItemNode[]): {
  history: WatchHistoryEntry[];
  watchLater: MediaItem[];
  finishedKeys: string[];
} {
  const history: WatchHistoryEntry[] = [];
  const watchLater: MediaItem[] = [];
  const finishedKeys: string[] = [];

  for (const row of rows) {
    const n = row.node;
    if (!n?.id || !n.title) continue;
    const posterUrl = n.main_picture?.large || n.main_picture?.medium || '';
    const item: MediaItem = {
      id: n.id,
      tmdbId: 0,
      malId: n.id,
      title: n.title,
      overview: (n.synopsis ?? '').slice(0, 400),
      posterUrl,
      backdropUrl: posterUrl,
      releaseDate: n.start_date ?? '',
      voteAverage: typeof n.mean === 'number' ? Number(n.mean.toFixed(1)) : 0,
      voteCount: 0,
      mediaType: 'ANIME',
      genres: ['Anime', ...(n.genres?.map((g) => g.name ?? '').filter(Boolean) ?? [])],
      popularity: 0
    };
    const st = (row.list_status?.status ?? '').toLowerCase();
    const watchedEps = Math.max(0, row.list_status?.num_episodes_watched ?? 0);
    const updatedMs = row.list_status?.updated_at
      ? Date.parse(row.list_status.updated_at) || Date.now()
      : Date.now();

    if (st === 'plan_to_watch') {
      watchLater.push(item);
    } else if (st === 'watching' || (st === 'completed' && watchedEps > 0)) {
      for (let ep = 1; ep <= Math.min(watchedEps, 200); ep++) {
        finishedKeys.push(`finished_ep_mal_${n.id}_s1_e${ep}`);
      }
      if (st === 'watching') {
        history.push({
          mediaId: n.id,
          tmdbId: 0,
          malId: n.id,
          mediaType: 'ANIME',
          title: n.title,
          posterUrl,
          backdropUrl: posterUrl,
          seasonNumber: 1,
          episodeNumber: Math.max(1, watchedEps + 1),
          positionMs: 0,
          durationMs: 0,
          updatedAt: updatedMs
        });
      }
    }
  }
  return { history, watchLater, finishedKeys };
}

function mergeIntoLocalStore(
  remoteHistory: WatchHistoryEntry[],
  remoteWatchLater: MediaItem[],
  finishedKeys: string[]
): void {
  const cur: StoreState = loadStoreState();
  const nextHistory = dedupeWatchHistoryEntries([...cur.watchHistory, ...remoteHistory]).slice(0, 80);
  const nextWatchLater = mergeMediaLists(cur.watchLater, remoteWatchLater);

  const watchedMap = loadWatchedMap();
  for (const fk of finishedKeys) {
    watchedMap[fk] = true;
  }
  saveWatchedMap(watchedMap);

  applyingSync = true;
  try {
    saveStoreState({
      ...cur,
      watchHistory: nextHistory,
      watchLater: nextWatchLater
    });
  } finally {
    applyingSync = false;
  }
}

async function resolveAniListIdForEntry(item: { title: string; aniListId?: number; malId?: number }): Promise<number | null> {
  if (item.aniListId && item.aniListId > 0) return item.aniListId;
  try {
    const query = item.malId
      ? `query ($malId: Int) { Media(idMal: $malId, type: ANIME) { id } }`
      : `query ($search: String) { Media(search: $search, type: ANIME) { id } }`;
    const variables = item.malId ? { malId: item.malId } : { search: item.title };
    const res = await fetch(ANILIST_GQL_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables })
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { data?: { Media?: { id?: number } } };
    return json.data?.Media?.id ?? null;
  } catch {
    return null;
  }
}

async function pushAnimeToAniList(accessToken: string, store: StoreState): Promise<void> {
  const mutation = `
    mutation ($mediaId: Int, $status: MediaListStatus, $progress: Int) {
      SaveMediaListEntry(mediaId: $mediaId, status: $status, progress: $progress) { id }
    }
  `;
  const animeHistory = store.watchHistory.filter((h) => h.mediaType === 'ANIME' || Boolean(h.aniListId) || Boolean(h.malId)).slice(0, 10);
  for (const h of animeHistory) {
    const aniId = await resolveAniListIdForEntry(h);
    if (!aniId) continue;
    const finished = h.durationMs > 0 && h.positionMs / h.durationMs >= 0.85;
    const progress = finished ? Math.max(1, h.episodeNumber) : Math.max(0, h.episodeNumber - 1);
    if (progress <= 0) continue;
    await fetch(ANILIST_GQL_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`
      },
      body: JSON.stringify({
        query: mutation,
        variables: {
          mediaId: aniId,
          status: 'CURRENT',
          progress
        }
      })
    }).catch(() => {});
  }
}

export async function syncAniListLists(): Promise<void> {
  const sessions = loadStoredSessions();
  const al = sessions.anilist;
  if (!al?.accessToken) return;

  patchSnapshot({ syncing: true, errorMessage: null, statusMessage: 'Syncing AniList lists...' });
  try {
    const query = `
      query ($userId: Int) {
        MediaListCollection(userId: $userId, type: ANIME) {
          lists {
            status
            entries {
              status
              progress
              updatedAt
              media {
                id
                idMal
                episodes
                seasonYear
                averageScore
                genres
                bannerImage
                description(asHtml: false)
                coverImage { extraLarge large }
                title { english romaji native }
              }
            }
          }
        }
      }
    `;
    const res = await fetch(ANILIST_GQL_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${al.accessToken}`
      },
      body: JSON.stringify({ query, variables: { userId: Number(al.userId) } })
    });
    if (!res.ok) throw new Error(`AniList list sync failed (${res.status})`);
    const json = (await res.json()) as {
      data?: { MediaListCollection?: { lists?: Array<{ status?: string; entries?: AniListCollectionEntry[] }> } };
    };
    const lists = json.data?.MediaListCollection?.lists ?? [];
    const normalized = normalizeAniListCollection(lists);
    mergeIntoLocalStore(normalized.history, normalized.watchLater, normalized.finishedKeys);
    await pushAnimeToAniList(al.accessToken, loadStoreState());

    const nextSessions = loadStoredSessions();
    if (nextSessions.anilist) {
      saveStoredSessions({
        ...nextSessions,
        anilist: { ...nextSessions.anilist, lastSyncedAt: Date.now() }
      });
    }
    patchSnapshot({
      syncing: false,
      statusMessage: `AniList synced (${normalized.history.length} watching, ${normalized.watchLater.length} plan to watch).`
    });
  } catch (err) {
    patchSnapshot({
      syncing: false,
      errorMessage: err instanceof Error ? err.message : 'AniList sync failed'
    });
  }
}

async function ensureFreshMalToken(): Promise<TrackerAccountSession | null> {
  const sessions = loadStoredSessions();
  const mal = sessions.mal;
  if (!mal?.accessToken) return null;
  if (!mal.expiresAtMs || mal.expiresAtMs - Date.now() > 60_000 || !mal.refreshToken) {
    return mal;
  }
  try {
    const res = await fetch('/api/tracker/mal/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        grantType: 'refresh_token',
        refreshToken: mal.refreshToken,
        clientId: mal.clientIdUsed || buildMergedClientConfig().malClientId
      })
    });
    if (!res.ok) return mal;
    const data = (await res.json()) as { access_token?: string; refresh_token?: string; expires_in?: number };
    if (!data.access_token) return mal;
    const updated: TrackerAccountSession = {
      ...mal,
      accessToken: data.access_token,
      refreshToken: data.refresh_token ?? mal.refreshToken,
      expiresAtMs: Date.now() + (data.expires_in ?? 2678400) * 1000
    };
    saveStoredSessions({ ...sessions, mal: updated });
    return updated;
  } catch {
    return mal;
  }
}

export async function syncMalLists(): Promise<void> {
  const mal = await ensureFreshMalToken();
  if (!mal?.accessToken) return;

  patchSnapshot({ syncing: true, errorMessage: null, statusMessage: 'Syncing MyAnimeList lists...' });
  try {
    const res = await fetch('/api/tracker/mal/list?limit=100', {
      headers: { Authorization: `Bearer ${mal.accessToken}` }
    });
    if (!res.ok) throw new Error(`MyAnimeList fetch failed (${res.status})`);
    const json = (await res.json()) as { data?: MalListItemNode[] };
    const rows = Array.isArray(json.data) ? json.data : [];
    const normalized = normalizeMalListItems(rows);
    mergeIntoLocalStore(normalized.history, normalized.watchLater, normalized.finishedKeys);

    // Push recent MAL anime watch progress from MetaStream
    const animeHistory = loadStoreState().watchHistory
      .filter((h) => h.malId && h.malId > 0)
      .slice(0, 10);
    for (const h of animeHistory) {
      const finished = h.durationMs > 0 && h.positionMs / h.durationMs >= 0.85;
      const ep = finished ? Math.max(1, h.episodeNumber) : Math.max(0, h.episodeNumber - 1);
      if (ep <= 0 || !h.malId) continue;
      await fetch(`/api/tracker/mal/anime/${h.malId}/status`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${mal.accessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ status: 'watching', numWatchedEpisodes: ep })
      }).catch(() => {});
    }

    const nextSessions = loadStoredSessions();
    if (nextSessions.mal) {
      saveStoredSessions({
        ...nextSessions,
        mal: { ...nextSessions.mal, lastSyncedAt: Date.now() }
      });
    }
    patchSnapshot({
      syncing: false,
      statusMessage: `MyAnimeList synced (${normalized.history.length} watching, ${normalized.watchLater.length} plan to watch).`
    });
  } catch (err) {
    patchSnapshot({
      syncing: false,
      errorMessage: err instanceof Error ? err.message : 'MyAnimeList sync failed'
    });
  }
}

export async function syncAllConnectedTrackers(): Promise<void> {
  if (snapshot.anilist) await syncAniListLists();
  if (snapshot.mal) await syncMalLists();
}

function scheduleTrackerProgressPush(): void {
  if (applyingSync) return;
  const sessions = loadStoredSessions();
  if (!sessions.anilist && !sessions.mal) return;
  if (pushTimer !== null) window.clearTimeout(pushTimer);
  pushTimer = window.setTimeout(() => {
    pushTimer = null;
    const latest = loadStoreState();
    const topAnime = latest.watchHistory.find((h) => h.mediaType === 'ANIME' || Boolean(h.aniListId) || Boolean(h.malId));
    if (!topAnime) return;
    const finished = topAnime.durationMs > 0 && topAnime.positionMs / topAnime.durationMs >= 0.85;
    const ep = finished ? topAnime.episodeNumber : Math.max(0, topAnime.episodeNumber - 1);
    if (ep <= 0) return;
    const sig = `${topAnime.aniListId ?? 0}:${topAnime.malId ?? 0}:${topAnime.title}:${ep}`;
    if (localStorage.getItem(LAST_PUSHED_SIG_KEY) === sig) return;
    localStorage.setItem(LAST_PUSHED_SIG_KEY, sig);

    if (sessions.anilist?.accessToken) {
      void pushAnimeToAniList(sessions.anilist.accessToken, latest);
    }
    if (sessions.mal?.accessToken && topAnime.malId) {
      void fetch(`/api/tracker/mal/anime/${topAnime.malId}/status`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${sessions.mal.accessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ status: 'watching', numWatchedEpisodes: ep })
      }).catch(() => {});
    }
  }, 4000);
}

export function initAnimeTrackerSync(): void {
  if (initStarted) return;
  initStarted = true;
  void refreshTrackerClientConfig();

  if (typeof window !== 'undefined') {
    window.addEventListener('message', (ev) => {
      if (ev.origin !== OFFICIAL_WEB_ORIGIN && ev.origin !== window.location.origin) return;
      const msg = ev.data as {
        type?: string;
        provider?: string;
        accessToken?: string;
        expiresInSec?: number;
        code?: string;
        state?: string;
      } | null;
      if (!msg || msg.type !== 'metastream_oauth') return;
      if (msg.provider === 'anilist' && msg.accessToken) {
        void completeAniListToken(msg.accessToken, msg.expiresInSec);
      } else if (msg.provider === 'mal' && msg.code) {
        void completeMalAuthorizationCode(msg.code, msg.state);
      }
    });
  }

  subscribeStore(() => {
    scheduleTrackerProgressPush();
  });
}
