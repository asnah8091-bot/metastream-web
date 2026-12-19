/// <reference lib="webworker" />
import { clientsClaim } from 'workbox-core';
import { ExpirationPlugin } from 'workbox-expiration';
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { NetworkOnly, StaleWhileRevalidate } from 'workbox-strategies';

declare let self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
};

const OFFLINE_CACHE_NAME = 'metaserch-offline-v1';
const MP4_CHUNK_SIZE = 4 * 1024 * 1024;
const IDB_DB_NAME = 'keyval-store';
const IDB_STORE_NAME = 'keyval';

self.skipWaiting();
clientsClaim();

cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST || []);

const fallbackIndexHandler = createHandlerBoundToURL('/index.html');

registerRoute(
  new NavigationRoute(
    async (options) => {
      try {
        const netRes = await fetch(options.request, { cache: 'no-store' });
        if (netRes && netRes.ok) {
          return netRes;
        }
      } catch {
        // Offline fallback to precached SPA shell
      }
      return fallbackIndexHandler(options);
    },
    {
      denylist: [/^\/api\//, /^\/_vercel\//, /^\/offline-stream\//, /^\/sw\.js$/, /^\/manifest\.webmanifest$/, /^\/favicon\.ico$/, /^\/robots\.txt$/, /^\/sitemap\.xml$/, /^\/google[a-z0-9]+\.html$/i]
    }
  )
);

registerRoute(
  ({ url }) => url.pathname.startsWith('/api/'),
  new NetworkOnly()
);

registerRoute(
  ({ url }) => url.hostname === 'image.tmdb.org' || url.hostname === 's4.anilist.co',
  new StaleWhileRevalidate({
    cacheName: 'metaserch-posters-v1',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 250,
        maxAgeSeconds: 7 * 24 * 3600
      })
    ]
  })
);

function idbGet<T>(key: string): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_DB_NAME);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(IDB_STORE_NAME)) {
        req.result.createObjectStore(IDB_STORE_NAME);
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE_NAME)) {
        db.close();
        resolve(undefined);
        return;
      }
      const tx = db.transaction(IDB_STORE_NAME, 'readonly');
      const getReq = tx.objectStore(IDB_STORE_NAME).get(key);
      getReq.onsuccess = () => {
        db.close();
        resolve(getReq.result as T | undefined);
      };
      getReq.onerror = () => {
        db.close();
        reject(getReq.error);
      };
    };
    req.onerror = () => reject(req.error);
  });
}

async function readMp4Slice(
  downloadId: string,
  storageMode: string,
  start: number,
  end: number
): Promise<Uint8Array> {
  const targetLen = end - start + 1;
  const out = new Uint8Array(targetLen);

  if (storageMode === 'opfs-mp4' && typeof navigator.storage?.getDirectory === 'function') {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle('metaserch-offline', { create: false });
    const fileHandle = await dir.getFileHandle(`${downloadId}.mp4`, { create: false });
    const file = await fileHandle.getFile();
    const slice = await file.slice(start, end + 1).arrayBuffer();
    out.set(new Uint8Array(slice), 0);
    return out;
  }

  let offset = 0;
  let pos = start;
  while (pos <= end) {
    const chunkIdx = Math.floor(pos / MP4_CHUNK_SIZE);
    const inChunkStart = pos % MP4_CHUNK_SIZE;
    const chunkBuf = await idbGet<ArrayBuffer>(`offline-chunk:${downloadId}:${chunkIdx}`);
    if (!chunkBuf) {
      throw new Error(`Missing chunk ${chunkIdx}`);
    }
    const view = new Uint8Array(chunkBuf);
    const take = Math.min(end - pos + 1, view.byteLength - inChunkStart);
    if (take <= 0) break;
    out.set(view.subarray(inChunkStart, inChunkStart + take), offset);
    offset += take;
    pos += take;
  }
  return out;
}

async function handleOfflineStreamRequest(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const parts = url.pathname.replace(/^\/offline-stream\//, '').split('/');
  const downloadId = parts[0] ?? '';
  const tail = parts.slice(1).join('/');

  if (tail && tail !== 'video.mp4') {
    const cache = await caches.open(OFFLINE_CACHE_NAME);
    const match = await cache.match(request);
    if (match) return match;
    return new Response('Offline segment not found', { status: 404 });
  }

  const meta = await idbGet<{ totalBytes: number; storageMode: string; mimeType?: string }>(
    `offline-meta:${downloadId}`
  );
  if (!meta || !meta.totalBytes) {
    return new Response('Offline video metadata missing', { status: 404 });
  }

  const totalBytes = meta.totalBytes;
  const rangeHeader = request.headers.get('Range');
  const contentType = meta.mimeType || 'video/mp4';

  if (!rangeHeader) {
    let pos = 0;
    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          if (pos >= totalBytes) {
            controller.close();
            return;
          }
          const end = Math.min(totalBytes - 1, pos + MP4_CHUNK_SIZE - 1);
          const chunk = await readMp4Slice(downloadId, meta.storageMode, pos, end);
          pos = end + 1;
          controller.enqueue(chunk);
        } catch (err) {
          controller.error(err);
        }
      }
    });
    return new Response(stream, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Accept-Ranges': 'bytes',
        'Content-Length': String(totalBytes),
        'Cache-Control': 'no-store'
      }
    });
  }

  let start = 0;
  let requestedEnd = totalBytes - 1;
  const stdMatch = /^bytes=(\d+)-(\d*)$/i.exec(rangeHeader.trim());
  const suffixMatch = /^bytes=-(\d+)$/i.exec(rangeHeader.trim());
  if (stdMatch) {
    start = Number(stdMatch[1]);
    requestedEnd = stdMatch[2] ? Number(stdMatch[2]) : Math.min(totalBytes - 1, start + MP4_CHUNK_SIZE - 1);
  } else if (suffixMatch) {
    const suffixLen = Number(suffixMatch[1]);
    if (!Number.isFinite(suffixLen) || suffixLen <= 0) {
      return new Response('Range Not Satisfiable', {
        status: 416,
        headers: { 'Content-Range': `bytes */${totalBytes}` }
      });
    }
    start = Math.max(0, totalBytes - suffixLen);
    requestedEnd = totalBytes - 1;
  } else {
    return new Response('Range Not Satisfiable', {
      status: 416,
      headers: { 'Content-Range': `bytes */${totalBytes}` }
    });
  }

  const end = Math.min(totalBytes - 1, requestedEnd);

  if (Number.isNaN(start) || Number.isNaN(end) || start < 0 || start >= totalBytes || start > end) {
    return new Response('Range Not Satisfiable', {
      status: 416,
      headers: { 'Content-Range': `bytes */${totalBytes}` }
    });
  }

  const boundedEnd = Math.min(end, start + MP4_CHUNK_SIZE - 1);
  const bytes = await readMp4Slice(downloadId, meta.storageMode, start, boundedEnd);
  return new Response(bytes.buffer as ArrayBuffer, {
    status: 206,
    headers: {
      'Content-Type': contentType,
      'Content-Range': `bytes ${start}-${boundedEnd}/${totalBytes}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': String(bytes.byteLength),
      'Cache-Control': 'no-store'
    }
  });
}

self.addEventListener('fetch', (event: FetchEvent) => {
  const url = new URL(event.request.url);
  if (url.origin === self.location.origin && url.pathname.startsWith('/offline-stream/')) {
    event.respondWith(handleOfflineStreamRequest(event.request));
  }
});
