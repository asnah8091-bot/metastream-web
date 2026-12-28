import { apiClient } from './apiClient';

export type BadgeStatus = 'PLAYABLE' | 'UNRELEASED' | 'NO_STREAM_CONFIRMED' | 'UNKNOWN';
export interface BadgeEntry {
  status: BadgeStatus;
  hasSub: boolean | null;
  hasDub: boolean | null;
}

const CACHE_KEY = 'metastream_anime_badges_v1';
const TTL_MS = 60 * 60 * 1000;
const memoryCache = new Map<number, { exp: number; entry: BadgeEntry }>();
const pendingCallbacks = new Map<number, Array<(e: BadgeEntry) => void>>();
const queuedIds = new Set<number>();
let flushTimer: number | null = null;
let hydrated = false;

function hydrate() {
  if (hydrated) return;
  hydrated = true;
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, { exp: number; entry: BadgeEntry }>;
    const now = Date.now();
    for (const [k, v] of Object.entries(parsed)) {
      const id = Number(k);
      if (id > 0 && v && v.exp > now && v.entry) {
        memoryCache.set(id, v);
      }
    }
  } catch {
    // ignore corrupt cache
  }
}

function persist() {
  try {
    const now = Date.now();
    const out: Record<string, { exp: number; entry: BadgeEntry }> = {};
    for (const [id, val] of memoryCache.entries()) {
      if (val.exp > now) out[String(id)] = val;
    }
    localStorage.setItem(CACHE_KEY, JSON.stringify(out));
  } catch {
    // ignore storage quota errors
  }
}

async function flushQueue() {
  flushTimer = null;
  const batchIds = Array.from(queuedIds).slice(0, 12);
  if (batchIds.length === 0) return;
  batchIds.forEach((id) => queuedIds.delete(id));
  if (queuedIds.size > 0) {
    flushTimer = window.setTimeout(flushQueue, 200);
  }
  try {
    const res = await apiClient.getAnimeAvailabilityBatch(batchIds.map((aniListId) => ({ aniListId })));
    const exp = Date.now() + TTL_MS;
    for (const id of batchIds) {
      const entry = res.results?.[id];
      if (!entry) continue;
      memoryCache.set(id, { exp, entry });
      const cbs = pendingCallbacks.get(id) ?? [];
      pendingCallbacks.delete(id);
      cbs.forEach((cb) => cb(entry));
    }
    persist();
  } catch {
    batchIds.forEach((id) => pendingCallbacks.delete(id));
  }
}

export function getCachedBadge(aniListId: number): BadgeEntry | null {
  hydrate();
  const hit = memoryCache.get(aniListId);
  return hit && hit.exp > Date.now() ? hit.entry : null;
}

export function requestAnimeBadge(aniListId: number, cb: (entry: BadgeEntry) => void): () => void {
  if (aniListId <= 0) return () => undefined;
  hydrate();
  const cached = getCachedBadge(aniListId);
  if (cached) {
    cb(cached);
    return () => undefined;
  }
  const list = pendingCallbacks.get(aniListId) ?? [];
  list.push(cb);
  pendingCallbacks.set(aniListId, list);
  queuedIds.add(aniListId);
  if (flushTimer === null) {
    flushTimer = window.setTimeout(flushQueue, 80);
  }
  return () => {
    const current = pendingCallbacks.get(aniListId);
    if (!current) return;
    const filtered = current.filter((fn) => fn !== cb);
    if (filtered.length === 0) pendingCallbacks.delete(aniListId);
    else pendingCallbacks.set(aniListId, filtered);
  };
}
