import {
  createUserWithEmailAndPassword,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
  type User
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { useSyncExternalStore } from 'react';
import { loadStoreState, saveStoreState, subscribeStore } from '../state/store';
import {
  clampJsonArray,
  clampJsonObject,
  mergeCloudAndLocalStore,
  sanitizeDisplayName,
  watchedMapFromHistory,
  type CloudUserDocPayload,
  type WatchedProgressMap
} from './cloudSyncMerge';
import { getFirebaseAuth, getFirebaseDb } from './firebaseClient';

const WATCHED_MAP_STORAGE_KEY = 'metaserch_watched_map_v1';
const ANDROID_PREFS_CACHE_KEY = 'metaserch_android_prefs_cache_v1';

export interface CloudAccountSnapshot {
  initialized: boolean;
  uid: string | null;
  email: string | null;
  googleName: string | null;
  googlePhotoUrl: string | null;
  providerIds: string[];
  syncing: boolean;
  lastSyncedAt: number | null;
  statusText: string;
  errorMessage: string | null;
}

let accountState: CloudAccountSnapshot = {
  initialized: false,
  uid: null,
  email: null,
  googleName: null,
  googlePhotoUrl: null,
  providerIds: [],
  syncing: false,
  lastSyncedAt: null,
  statusText: 'Local profile mode. Sign in to sync history, watched status, watchlist, and reminders across Web & Android.',
  errorMessage: null
};

const accountListeners = new Set<() => void>();
let initDone = false;
let applyingRemote = false;
let pushTimer: number | null = null;
let cachedCreatedAt: unknown = null;
let hasExistingRemoteDoc = false;
let lastSyncedUid: string | null = null;

function notifyAccountListeners(): void {
  for (const l of accountListeners) l();
}

function patchAccountState(patch: Partial<CloudAccountSnapshot>): void {
  accountState = { ...accountState, ...patch };
  notifyAccountListeners();
}

export function getCloudAccountState(): CloudAccountSnapshot {
  return accountState;
}

export function subscribeCloudAccount(listener: () => void): () => void {
  accountListeners.add(listener);
  return () => accountListeners.delete(listener);
}

export function useCloudAccountState(): CloudAccountSnapshot {
  return useSyncExternalStore(subscribeCloudAccount, getCloudAccountState, getCloudAccountState);
}

export function loadLocalWatchedMap(): WatchedProgressMap {
  try {
    const raw = localStorage.getItem(WATCHED_MAP_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as WatchedProgressMap) : {};
  } catch {
    return {};
  }
}

function saveLocalWatchedMap(map: WatchedProgressMap): void {
  try {
    localStorage.setItem(WATCHED_MAP_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore quota failure
  }
}

function loadCachedAndroidPrefsJson(): string {
  try {
    const raw = localStorage.getItem(ANDROID_PREFS_CACHE_KEY);
    if (raw && raw.length <= 65536) return raw;
  } catch {
    // Ignore
  }
  return '{}';
}

function saveCachedAndroidPrefsJson(raw: string | undefined): void {
  if (!raw || typeof raw !== 'string') return;
  try {
    localStorage.setItem(ANDROID_PREFS_CACHE_KEY, raw.slice(0, 65536));
  } catch {
    // Ignore
  }
}

function validHttpUrl(url: string | null | undefined): string {
  const clean = (url ?? '').trim();
  if (!clean) return '';
  if (/^https?:\/\//i.test(clean)) return clean.slice(0, 1024);
  return '';
}

function buildWritableCloudFields(user: User, preferWatchedMap?: WatchedProgressMap): Omit<CloudUserDocPayload, 'uid'> & { uid: string } {
  const store = loadStoreState();
  const watchedMap = watchedMapFromHistory(preferWatchedMap ?? loadLocalWatchedMap(), store.watchHistory);
  saveLocalWatchedMap(watchedMap);

  const googlePhotoUrl = validHttpUrl(user.photoURL);
  const avatarId = (store.preferences.profileAvatarId ?? 'default').trim().slice(0, 40) || 'default';
  const safeAvatarId = avatarId === 'google' && !googlePhotoUrl ? 'default' : avatarId;

  return {
    uid: user.uid,
    email: (user.email ?? '').trim().slice(0, 254),
    displayName: sanitizeDisplayName(store.displayName),
    avatarId: safeAvatarId,
    googleName: (user.displayName ?? '').trim().slice(0, 64),
    googlePhotoUrl,
    watchHistoryJson: clampJsonArray(store.watchHistory, 200000),
    watchedMapJson: clampJsonObject(watchedMap, 100000),
    watchLaterJson: clampJsonArray(store.watchLater, 120000),
    favoritesJson: clampJsonArray(store.favorites, 120000),
    playlistsJson: clampJsonArray(store.playlists, 120000),
    remindersJson: clampJsonArray(store.reminders, 80000),
    preferencesJson: clampJsonObject({ ...store.preferences }, 32768),
    androidPrefsJson: loadCachedAndroidPrefsJson(),
    updatedAtMs: Date.now()
  };
}

async function writeCloudDocument(user: User, watchedMapOverride?: WatchedProgressMap): Promise<void> {
  const db = getFirebaseDb();
  const docRef = doc(db, 'users', user.uid);
  const fields = buildWritableCloudFields(user, watchedMapOverride);

  if (hasExistingRemoteDoc && cachedCreatedAt != null) {
    const { uid: _uid, ...mutableFields } = fields;
    await updateDoc(docRef, {
      ...mutableFields,
      updatedAt: serverTimestamp()
    });
  } else {
    const existingSnap = await getDoc(docRef);
    if (existingSnap.exists()) {
      hasExistingRemoteDoc = true;
      cachedCreatedAt = existingSnap.data()?.createdAt ?? serverTimestamp();
      const { uid: _uid, ...mutableFields } = fields;
      await updateDoc(docRef, {
        ...mutableFields,
        updatedAt: serverTimestamp()
      });
    } else {
      await setDoc(docRef, {
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      hasExistingRemoteDoc = true;
    }
  }
}

export async function pushLocalSnapshotToCloud(): Promise<void> {
  const auth = getFirebaseAuth();
  const user = auth.currentUser;
  if (!user) return;
  patchAccountState({ syncing: true, errorMessage: null });
  try {
    await writeCloudDocument(user);
    const now = Date.now();
    patchAccountState({
      syncing: false,
      lastSyncedAt: now,
      statusText: `Synced with ${user.email || user.displayName || 'cloud account'} • Ready across Web & Android.`
    });
  } catch (err) {
    patchAccountState({
      syncing: false,
      errorMessage: formatAuthError(err)
    });
  }
}

export async function syncWithCloud(options?: { preferLocalOverRemote?: boolean; isFirstSignIn?: boolean }): Promise<void> {
  const auth = getFirebaseAuth();
  const user = auth.currentUser;
  if (!user) return;

  patchAccountState({ syncing: true, errorMessage: null, statusText: 'Syncing profile, history, watchlist & reminders...' });
  try {
    const db = getFirebaseDb();
    const docRef = doc(db, 'users', user.uid);
    const snap = await getDoc(docRef);
    const remoteData = snap.exists() ? (snap.data() as Partial<CloudUserDocPayload> & { createdAt?: unknown }) : null;
    if (snap.exists()) {
      hasExistingRemoteDoc = true;
      cachedCreatedAt = remoteData?.createdAt ?? null;
      saveCachedAndroidPrefsJson(remoteData?.androidPrefsJson);
    } else {
      hasExistingRemoteDoc = false;
      cachedCreatedAt = null;
    }

    const local = loadStoreState();
    const localWatchedMap = loadLocalWatchedMap();
    const { mergedState, mergedWatchedMap } = mergeCloudAndLocalStore({
      local,
      localWatchedMap,
      remoteDoc: remoteData,
      authName: user.displayName,
      authPhotoUrl: validHttpUrl(user.photoURL),
      isFirstSignIn: Boolean(options?.isFirstSignIn),
      preferLocalOverRemote: Boolean(options?.preferLocalOverRemote)
    });

    applyingRemote = true;
    try {
      saveStoreState(mergedState);
      saveLocalWatchedMap(mergedWatchedMap);
    } finally {
      applyingRemote = false;
    }

    await writeCloudDocument(user, mergedWatchedMap);
    const now = Date.now();
    patchAccountState({
      syncing: false,
      lastSyncedAt: now,
      errorMessage: null,
      statusText: `Synced (${mergedState.watchHistory.length} watching, ${mergedState.watchLater.length} saved, ${mergedState.reminders.length} reminders)`
    });
  } catch (err) {
    patchAccountState({
      syncing: false,
      errorMessage: formatAuthError(err),
      statusText: 'Cloud sync paused: check network connection and retry.'
    });
  }
}

function schedulePush(): void {
  if (applyingRemote) return;
  const user = getFirebaseAuth().currentUser;
  if (!user) return;
  if (pushTimer !== null) {
    window.clearTimeout(pushTimer);
  }
  pushTimer = window.setTimeout(() => {
    pushTimer = null;
    void pushLocalSnapshotToCloud();
  }, 1400);
}

export function initFirebaseSync(): void {
  if (initDone) return;
  initDone = true;
  const auth = getFirebaseAuth();

  void getRedirectResult(auth).catch((err) => {
    patchAccountState({ errorMessage: formatAuthError(err) });
  });

  onAuthStateChanged(auth, (user) => {
    if (user) {
      const firstForSession = lastSyncedUid !== user.uid;
      lastSyncedUid = user.uid;
      patchAccountState({
        initialized: true,
        uid: user.uid,
        email: user.email,
        googleName: user.displayName,
        googlePhotoUrl: validHttpUrl(user.photoURL) || null,
        providerIds: user.providerData.map((p) => p.providerId),
        errorMessage: null
      });
      void syncWithCloud({ isFirstSignIn: firstForSession });
    } else {
      lastSyncedUid = null;
      hasExistingRemoteDoc = false;
      cachedCreatedAt = null;
      patchAccountState({
        initialized: true,
        uid: null,
        email: null,
        googleName: null,
        googlePhotoUrl: null,
        providerIds: [],
        syncing: false,
        lastSyncedAt: null,
        errorMessage: null,
        statusText: 'Local profile mode. Sign in with Google or Email to sync across Web & Android.'
      });
    }
  });

  subscribeStore(() => {
    schedulePush();
  });

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && getFirebaseAuth().currentUser) {
        void syncWithCloud();
      }
    });
  }
}

export async function signInWithGoogleAccount(): Promise<void> {
  const auth = getFirebaseAuth();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  patchAccountState({ syncing: true, errorMessage: null });
  try {
    await signInWithPopup(auth, provider);
  } catch (err) {
    const code = (err as { code?: string })?.code ?? '';
    if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
      await signInWithRedirect(auth, provider);
      return;
    }
    patchAccountState({ syncing: false, errorMessage: formatAuthError(err) });
    throw err;
  }
}

export async function signInWithEmailAccount(email: string, password: string): Promise<void> {
  const auth = getFirebaseAuth();
  patchAccountState({ syncing: true, errorMessage: null });
  try {
    await signInWithEmailAndPassword(auth, email.trim(), password);
  } catch (err) {
    patchAccountState({ syncing: false, errorMessage: formatAuthError(err) });
    throw err;
  }
}

export async function signUpWithEmailAccount(
  email: string,
  password: string,
  preferredDisplayName?: string
): Promise<void> {
  const auth = getFirebaseAuth();
  patchAccountState({ syncing: true, errorMessage: null });
  try {
    const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
    const chosenName = (preferredDisplayName ?? '').trim().slice(0, 64);
    if (chosenName) {
      await updateProfile(cred.user, { displayName: chosenName });
    }
    await syncWithCloud({ isFirstSignIn: true });
  } catch (err) {
    patchAccountState({ syncing: false, errorMessage: formatAuthError(err) });
    throw err;
  }
}

export async function signOutCloudAccount(): Promise<void> {
  const auth = getFirebaseAuth();
  if (pushTimer !== null) {
    window.clearTimeout(pushTimer);
    pushTimer = null;
  }
  await signOut(auth);
}

function formatAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code ?? '';
  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'Sign-in cancelled before finishing.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized for Google Sign-In.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try Sign In instead.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    default:
      return err instanceof Error ? err.message : 'Authentication or sync failed.';
  }
}
