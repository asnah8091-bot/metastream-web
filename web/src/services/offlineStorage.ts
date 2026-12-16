import { del, get, keys as idbKeys, set } from 'idb-keyval';
import type { MediaItem, OfflineDownloadRecord } from '@metaserch/shared';

export const OFFLINE_CACHE_NAME = 'metaserch-offline-v1';
const DOWNLOAD_LIST_KEY = 'metaserch-offline-downloads-v1';
const MP4_CHUNK_SIZE = 4 * 1024 * 1024;

export function isHlsStreamDrmProtected(playlistText: string): boolean {
  const lines = playlistText.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('#EXT-X-KEY') && !trimmed.startsWith('#EXT-X-SESSION-KEY')) continue;
    if (/KEYFORMAT=/i.test(trimmed) && !/KEYFORMAT="identity"/i.test(trimmed)) {
      return true;
    }
    const methodMatch = /METHOD=([A-Z0-9-]+)/i.exec(trimmed);
    const method = (methodMatch?.[1] ?? 'NONE').toUpperCase();
    if (method !== 'NONE' && method !== 'AES-128') {
      return true;
    }
  }
  return false;
}

export function parseM3u8Segments(playlistText: string, baseUrl: string): string[] {
  const segments: string[] = [];
  for (const rawLine of playlistText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    try {
      segments.push(new URL(line, baseUrl).toString());
    } catch {
      // Ignore malformed line
    }
  }
  return segments;
}

export async function listOfflineDownloads(): Promise<OfflineDownloadRecord[]> {
  const records = await get<OfflineDownloadRecord[]>(DOWNLOAD_LIST_KEY);
  return Array.isArray(records) ? records : [];
}

async function saveOfflineDownloadRecord(record: OfflineDownloadRecord): Promise<void> {
  const existing = await listOfflineDownloads();
  const next = [record, ...existing.filter((r) => r.id !== record.id)];
  await set(DOWNLOAD_LIST_KEY, next);
}

export async function reconcileInterruptedDownloads(): Promise<void> {
  const list = await listOfflineDownloads();
  let changed = false;
  const updated = list.map((rec) => {
    if (rec.status === 'DOWNLOADING' || rec.status === 'QUEUED') {
      changed = true;
      return {
        ...rec,
        status: 'FAILED' as const,
        errorMessage: 'Download interrupted before completion',
        updatedAt: Date.now()
      };
    }
    return rec;
  });
  if (changed) {
    await set(DOWNLOAD_LIST_KEY, updated);
  }
}

async function purgeDownloadBinaryArtifacts(downloadId: string, fallbackTotalBytes = 0): Promise<void> {
  if ('caches' in window) {
    const cache = await caches.open(OFFLINE_CACHE_NAME);
    const cacheKeys = await cache.keys();
    const prefix = `${window.location.origin}/offline-stream/${downloadId}/`;
    await Promise.all(cacheKeys.filter((req) => req.url.startsWith(prefix)).map((req) => cache.delete(req)));
  }

  if (typeof navigator.storage?.getDirectory === 'function') {
    try {
      const root = await navigator.storage.getDirectory();
      const dir = await root.getDirectoryHandle('metaserch-offline', { create: false });
      await dir.removeEntry(`${downloadId}.mp4`);
    } catch {
      // No OPFS artifact or already deleted
    }
  }

  try {
    const allKeys = await idbKeys();
    const chunkPrefix = `offline-chunk:${downloadId}:`;
    await Promise.all(
      allKeys
        .filter((k) => typeof k === 'string' && k.startsWith(chunkPrefix))
        .map((k) => del(k))
    );
  } catch {
    if (fallbackTotalBytes > 0) {
      const chunkCount = Math.ceil(fallbackTotalBytes / MP4_CHUNK_SIZE);
      for (let i = 0; i < chunkCount; i++) {
        await del(`offline-chunk:${downloadId}:${i}`);
      }
    }
  }
}

export async function deleteOfflineDownload(downloadId: string): Promise<void> {
  const list = await listOfflineDownloads();
  await set(
    DOWNLOAD_LIST_KEY,
    list.filter((r) => r.id !== downloadId)
  );
  const meta = await get<{ totalBytes: number; storageMode: string }>(`offline-meta:${downloadId}`);
  await del(`offline-meta:${downloadId}`);
  await purgeDownloadBinaryArtifacts(downloadId, meta?.totalBytes ?? 0);
}

export async function estimateStorageUsage(): Promise<{ usageMb: number; quotaMb: number }> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) {
    return { usageMb: 0, quotaMb: 0 };
  }
  const est = await navigator.storage.estimate();
  return {
    usageMb: Math.round((est.usage ?? 0) / (1024 * 1024)),
    quotaMb: Math.round((est.quota ?? 0) / (1024 * 1024))
  };
}

export async function startOfflineStreamDownload(params: {
  media: MediaItem;
  sourceUrl: string;
  mimeType: 'hls' | 'mp4';
  qualityLabel: string;
  seasonNumber?: number;
  episodeNumber?: number;
  episodeTitle?: string;
  onProgress?: (rec: OfflineDownloadRecord) => void;
}): Promise<OfflineDownloadRecord> {
  if (typeof navigator.storage?.persist === 'function') {
    void navigator.storage.persist().catch(() => false);
  }

  const downloadId = `dl_${params.media.tmdbId || params.media.id}_${params.seasonNumber ?? 0}_${params.episodeNumber ?? 0}_${Date.now()}`;
  const isOpfsSupported = typeof navigator.storage?.getDirectory === 'function';
  let record: OfflineDownloadRecord = {
    id: downloadId,
    mediaId: params.media.id,
    tmdbId: params.media.tmdbId,
    mediaType: params.media.mediaType,
    title: params.media.title,
    episodeTitle: params.episodeTitle,
    seasonNumber: params.seasonNumber ?? 0,
    episodeNumber: params.episodeNumber ?? 0,
    posterUrl: params.media.posterUrl,
    mimeType: params.mimeType,
    qualityLabel: params.qualityLabel,
    sourceUrl: params.sourceUrl,
    storageMode: params.mimeType === 'hls' ? 'cache-hls' : isOpfsSupported ? 'opfs-mp4' : 'idb-mp4',
    bytesDownloaded: 0,
    totalBytes: 0,
    segmentsDone: 0,
    segmentsTotal: 0,
    status: 'DOWNLOADING',
    createdAt: Date.now(),
    updatedAt: Date.now()
  };

  await saveOfflineDownloadRecord(record);
  params.onProgress?.(record);

  let wakeLock: { release: () => Promise<void> } | null = null;
  try {
    const wlNav = navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> } };
    if (wlNav.wakeLock) {
      wakeLock = await wlNav.wakeLock.request('screen').catch(() => null);
    }

    if (params.mimeType === 'hls') {
      const cache = await caches.open(OFFLINE_CACHE_NAME);
      const playlistRes = await fetch(params.sourceUrl);
      if (!playlistRes.ok) throw new Error(`Playlist download failed (${playlistRes.status})`);
      const playlistText = await playlistRes.text();
      if (isHlsStreamDrmProtected(playlistText)) {
        throw new Error('Stream uses DRM protection and cannot be saved offline');
      }

      const absOrigin = window.location.origin;
      const baseResolvedUrl = new URL(params.sourceUrl, absOrigin).toString();
      // Select highest-bandwidth variant playlist cleanly when master playlist is encountered
      let targetMediaPlaylist = playlistText;
      let targetBaseUrl = baseResolvedUrl;
      if (playlistText.includes('#EXT-X-STREAM-INF')) {
        const linesRaw = playlistText.split(/\r?\n/);
        let bestUrl = '';
        let bestBw = -1;
        let curBw = 0;
        for (const rawL of linesRaw) {
          const l = rawL.trim();
          if (l.startsWith('#EXT-X-STREAM-INF')) {
            const mBw = /(?:^|,)BANDWIDTH=(\d+)/i.exec(l);
            curBw = mBw ? Number(mBw[1]) : 0;
          } else if (l && !l.startsWith('#')) {
            if (curBw >= bestBw) {
              bestBw = curBw;
              bestUrl = new URL(l, baseResolvedUrl).toString();
            }
            curBw = 0;
          }
        }
        const variants = parseM3u8Segments(playlistText, baseResolvedUrl);
        const chosenVariant = bestUrl || variants[variants.length - 1];
        if (chosenVariant) {
          const varRes = await fetch(chosenVariant);
          if (!varRes.ok) throw new Error(`Variant playlist failed (${varRes.status})`);
          targetMediaPlaylist = await varRes.text();
          targetBaseUrl = chosenVariant;
        }
      }

      if (isHlsStreamDrmProtected(targetMediaPlaylist)) {
        throw new Error('Variant stream uses DRM protection and cannot be saved offline');
      }

      const lines = targetMediaPlaylist.split(/\r?\n/);
      const rewrittenLines: string[] = [];
      const segmentJobs: Array<{ remoteUrl: string; localPath: string }> = [];
      let segIdx = 0;
      let assetIdx = 0;

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) {
          rewrittenLines.push(rawLine);
          continue;
        }
        if (line.startsWith('#')) {
          if (line.startsWith('#EXT-X-KEY') || line.startsWith('#EXT-X-MAP')) {
            const updatedTag = rawLine.replace(/URI="([^"]+)"/, (_m, uri: string) => {
              const remoteAsset = new URL(uri, targetBaseUrl).toString();
              const localAssetPath = `/offline-stream/${downloadId}/asset-${assetIdx++}`;
              segmentJobs.push({ remoteUrl: remoteAsset, localPath: localAssetPath });
              return `URI="${localAssetPath}"`;
            });
            rewrittenLines.push(updatedTag);
          } else {
            rewrittenLines.push(rawLine);
          }
          continue;
        }
        const remoteUrl = new URL(line, targetBaseUrl).toString();
        const localPath = `/offline-stream/${downloadId}/seg-${String(segIdx).padStart(4, '0')}.ts`;
        segmentJobs.push({ remoteUrl, localPath });
        rewrittenLines.push(localPath);
        segIdx++;
      }

      record = { ...record, segmentsTotal: segmentJobs.length, updatedAt: Date.now() };
      await saveOfflineDownloadRecord(record);
      params.onProgress?.(record);

      for (let i = 0; i < segmentJobs.length; i++) {
        const job = segmentJobs[i]!;
        const segRes = await fetch(job.remoteUrl);
        if (!segRes.ok) throw new Error(`Segment ${i + 1} failed (${segRes.status})`);
        const blob = await segRes.blob();
        await cache.put(
          `${absOrigin}${job.localPath}`,
          new Response(blob, {
            status: 200,
            headers: { 'Content-Type': segRes.headers.get('content-type') || 'video/mp2t' }
          })
        );
        record = {
          ...record,
          segmentsDone: i + 1,
          bytesDownloaded: record.bytesDownloaded + blob.size,
          updatedAt: Date.now()
        };
        if ((i + 1) % 5 === 0 || i + 1 === segmentJobs.length) {
          await saveOfflineDownloadRecord(record);
          params.onProgress?.(record);
        }
      }

      await cache.put(
        `${absOrigin}/offline-stream/${downloadId}/index.m3u8`,
        new Response(rewrittenLines.join('\n'), {
          status: 200,
          headers: { 'Content-Type': 'application/vnd.apple.mpegurl' }
        })
      );

      record = {
        ...record,
        totalBytes: record.bytesDownloaded,
        status: 'COMPLETED',
        updatedAt: Date.now()
      };
      await saveOfflineDownloadRecord(record);
      params.onProgress?.(record);
      return record;
    }

    // Direct MP4 streaming chunk download
    const mp4Res = await fetch(params.sourceUrl);
    if (!mp4Res.ok || !mp4Res.body) {
      throw new Error(`MP4 download failed (${mp4Res.status})`);
    }
    const contentLength = Number(mp4Res.headers.get('content-length') ?? '0') || 0;
    record = { ...record, totalBytes: contentLength, updatedAt: Date.now() };
    await saveOfflineDownloadRecord(record);

    const reader = mp4Res.body.getReader();
    let totalSaved = 0;

    if (record.storageMode === 'opfs-mp4') {
      const root = await navigator.storage.getDirectory();
      const dir = await root.getDirectoryHandle('metaserch-offline', { create: true });
      const fileHandle = await dir.getFileHandle(`${downloadId}.mp4`, { create: true });
      const writable = await fileHandle.createWritable();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength > 0) {
            await writable.write(value);
            totalSaved += value.byteLength;
            record = { ...record, bytesDownloaded: totalSaved, updatedAt: Date.now() };
            params.onProgress?.(record);
          }
        }
      } finally {
        await writable.close();
      }
    } else {
      let pending = new Uint8Array(0);
      let chunkIdx = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;
        const merged = new Uint8Array(pending.byteLength + value.byteLength);
        merged.set(pending, 0);
        merged.set(value, pending.byteLength);
        pending = merged;
        while (pending.byteLength >= MP4_CHUNK_SIZE) {
          const slice = pending.slice(0, MP4_CHUNK_SIZE);
          await set(`offline-chunk:${downloadId}:${chunkIdx}`, slice.buffer);
          chunkIdx++;
          totalSaved += slice.byteLength;
          pending = pending.slice(MP4_CHUNK_SIZE);
          record = { ...record, bytesDownloaded: totalSaved, updatedAt: Date.now() };
          params.onProgress?.(record);
        }
      }
      if (pending.byteLength > 0) {
        await set(`offline-chunk:${downloadId}:${chunkIdx}`, pending.buffer);
        totalSaved += pending.byteLength;
      }
    }

    await set(`offline-meta:${downloadId}`, {
      totalBytes: totalSaved,
      storageMode: record.storageMode,
      mimeType: mp4Res.headers.get('content-type') || 'video/mp4'
    });

    record = {
      ...record,
      bytesDownloaded: totalSaved,
      totalBytes: totalSaved,
      status: 'COMPLETED',
      updatedAt: Date.now()
    };
    await saveOfflineDownloadRecord(record);
    params.onProgress?.(record);
    return record;
  } catch (err) {
    // Clean partial cache/OPFS/IDB artifacts while retaining failed status metadata
    await del(`offline-meta:${downloadId}`).catch(() => undefined);
    await purgeDownloadBinaryArtifacts(downloadId, record.bytesDownloaded).catch(() => undefined);
    record = {
      ...record,
      status: 'FAILED',
      errorMessage: (err as Error).message,
      updatedAt: Date.now()
    };
    await saveOfflineDownloadRecord(record);
    params.onProgress?.(record);
    throw err;
  } finally {
    if (wakeLock) {
      await wakeLock.release().catch(() => undefined);
    }
  }
}
