import net from 'node:net';
import {
  assertSafeIpAddress,
  parseSafeExternalUrl,
  readBoundedText,
  safeExternalFetch,
  type PinnedTarget,
  type SafeFetchOptions
} from './ssrfGuard.js';

interface CacheEntry {
  status: number;
  body: string;
  contentType: string;
  expiresAt: number;
}

const CACHE = new Map<string, CacheEntry>();
const MAX_CACHE_ENTRIES = 400;

async function resolveViaDoh(hostname: string): Promise<PinnedTarget | null> {
  const dohEndpoints = [
    `https://1.1.1.1/dns-query?name=${encodeURIComponent(hostname)}&type=A`,
    `https://8.8.8.8/resolve?name=${encodeURIComponent(hostname)}&type=A`
  ];
  for (const endpoint of dohEndpoints) {
    try {
      const parsedDoh = new URL(endpoint);
      const { response } = await safeExternalFetch(endpoint, {
        timeoutMs: 4000,
        pinnedOverride: { address: parsedDoh.hostname, family: 4 },
        headers: { accept: 'application/dns-json' }
      });
      if (!response.ok) continue;
      const text = await readBoundedText(response, 256 * 1024);
      const json = JSON.parse(text) as { Answer?: Array<{ type: number; data: string }> };
      const aRecord = json.Answer?.find((ans) => ans.type === 1 && net.isIPv4(ans.data));
      if (aRecord) {
        assertSafeIpAddress(aRecord.data);
        return { address: aRecord.data, family: 4 };
      }
    } catch {
      // Try next DoH resolver
    }
  }
  return null;
}

export interface FetchTextResult {
  ok: boolean;
  status: number;
  body: string;
  contentType: string;
  fromCache?: boolean;
}

export async function fetchResilientText(
  url: string,
  options: SafeFetchOptions & { cacheTtlMs?: number; maxBytes?: number; cacheKey?: string } = {}
): Promise<FetchTextResult> {
  const cacheKey = options.cacheKey ?? `${options.method ?? 'GET'}:${url}`;
  const ttlMs = options.cacheTtlMs ?? 0;
  const cached = ttlMs > 0 ? CACHE.get(cacheKey) : undefined;
  const now = Date.now();
  if (cached && cached.expiresAt > now) {
    return {
      ok: cached.status >= 200 && cached.status < 300,
      status: cached.status,
      body: cached.body,
      contentType: cached.contentType,
      fromCache: true
    };
  }

  const parsed = parseSafeExternalUrl(url);
  try {
    const { response } = await safeExternalFetch(url, options);
    const body = await readBoundedText(response, options.maxBytes);
    const contentType = response.headers.get('content-type') ?? 'text/plain';
    if (response.ok && ttlMs > 0) {
      if (CACHE.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = CACHE.keys().next().value;
        if (oldestKey) CACHE.delete(oldestKey);
      }
      CACHE.set(cacheKey, {
        status: response.status,
        body,
        contentType,
        expiresAt: now + ttlMs
      });
    }
    return { ok: response.ok, status: response.status, body, contentType };
  } catch (primaryErr) {
    // DoH fallback only when system DNS or primary connect failed for a domain name
    if (net.isIP(parsed.hostname) === 0 && !options.pinnedOverride) {
      const dohTarget = await resolveViaDoh(parsed.hostname);
      if (dohTarget) {
        try {
          const { response } = await safeExternalFetch(url, {
            ...options,
            pinnedOverride: dohTarget
          });
          const body = await readBoundedText(response, options.maxBytes);
          const contentType = response.headers.get('content-type') ?? 'text/plain';
          if (response.ok && ttlMs > 0) {
            CACHE.set(cacheKey, {
              status: response.status,
              body,
              contentType,
              expiresAt: now + ttlMs
            });
          }
          return { ok: response.ok, status: response.status, body, contentType };
        } catch {
          // Fall through to stale cache if present
        }
      }
    }
    if (cached) {
      return {
        ok: true,
        status: cached.status,
        body: cached.body,
        contentType: cached.contentType,
        fromCache: true
      };
    }
    throw primaryErr;
  }
}

export async function fetchResilientJson<T = unknown>(
  url: string,
  options: SafeFetchOptions & { cacheTtlMs?: number; cacheKey?: string } = {}
): Promise<T | null> {
  const res = await fetchResilientText(url, options);
  if (!res.ok || !res.body) return null;
  try {
    return JSON.parse(res.body) as T;
  } catch {
    return null;
  }
}
