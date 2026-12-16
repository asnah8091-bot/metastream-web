import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import ipaddr from 'ipaddr.js';
import psl from 'psl';
import { Agent, fetch as undiciFetch, type RequestInit as UndiciRequestInit, type Response as UndiciResponse } from 'undici';

const MAX_REDIRECTS = 5;
const DEFAULT_TIMEOUT_MS = 12_000;
const MAX_BUFFER_BYTES = 10 * 1024 * 1024; // 10 MB cap for JSON/HTML/subtitle/playlist responses

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

export function getProxySigningSecret(): string {
  const configured = process.env.PROXY_SIGNING_SECRET?.trim();
  return configured && configured.length >= 16 ? configured : EPHEMERAL_SECRET;
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
  '169.254.169.254'
]);

const BLOCKED_V4_CIDRS: Array<[ipaddr.IPv4, number]> = [
  ipaddr.parseCIDR('0.0.0.0/8') as [ipaddr.IPv4, number],
  ipaddr.parseCIDR('10.0.0.0/8') as [ipaddr.IPv4, number],
  ipaddr.parseCIDR('100.64.0.0/10') as [ipaddr.IPv4, number],
  ipaddr.parseCIDR('127.0.0.0/8') as [ipaddr.IPv4, number],
  ipaddr.parseCIDR('169.254.0.0/16') as [ipaddr.IPv4, number],
  ipaddr.parseCIDR('172.16.0.0/12') as [ipaddr.IPv4, number],
  ipaddr.parseCIDR('192.0.0.0/24') as [ipaddr.IPv4, number],
  ipaddr.parseCIDR('192.0.2.0/24') as [ipaddr.IPv4, number],
  ipaddr.parseCIDR('192.168.0.0/16') as [ipaddr.IPv4, number],
  ipaddr.parseCIDR('198.18.0.0/15') as [ipaddr.IPv4, number],
  ipaddr.parseCIDR('198.51.100.0/24') as [ipaddr.IPv4, number],
  ipaddr.parseCIDR('203.0.113.0/24') as [ipaddr.IPv4, number],
  ipaddr.parseCIDR('224.0.0.0/4') as [ipaddr.IPv4, number],
  ipaddr.parseCIDR('240.0.0.0/4') as [ipaddr.IPv4, number]
];

const BLOCKED_V6_CIDRS: Array<[ipaddr.IPv6, number]> = [
  ipaddr.parseCIDR('::/128') as [ipaddr.IPv6, number],
  ipaddr.parseCIDR('::1/128') as [ipaddr.IPv6, number],
  ipaddr.parseCIDR('::ffff:0:0/96') as [ipaddr.IPv6, number],
  ipaddr.parseCIDR('64:ff9b::/96') as [ipaddr.IPv6, number],
  ipaddr.parseCIDR('64:ff9b:1::/48') as [ipaddr.IPv6, number],
  ipaddr.parseCIDR('100::/64') as [ipaddr.IPv6, number],
  ipaddr.parseCIDR('2001::/32') as [ipaddr.IPv6, number],
  ipaddr.parseCIDR('2001:db8::/32') as [ipaddr.IPv6, number],
  ipaddr.parseCIDR('2002::/16') as [ipaddr.IPv6, number],
  ipaddr.parseCIDR('fc00::/7') as [ipaddr.IPv6, number],
  ipaddr.parseCIDR('fe80::/10') as [ipaddr.IPv6, number],
  ipaddr.parseCIDR('fec0::/10') as [ipaddr.IPv6, number],
  ipaddr.parseCIDR('ff00::/8') as [ipaddr.IPv6, number]
];

export function isPublicIpAddress(rawIp: string): boolean {
  const clean = rawIp.trim().replace(/^\[|\]$/g, '');
  if (!clean || clean.includes('%')) return false;
  if (!ipaddr.isValid(clean)) return false;

  const parsed = ipaddr.parse(clean);
  if (parsed.kind() === 'ipv4') {
    const v4 = parsed as ipaddr.IPv4;
    if (v4.range() !== 'unicast') return false;
    return !BLOCKED_V4_CIDRS.some(([netAddr, prefix]) => v4.match(netAddr, prefix));
  }

  const v6 = parsed as ipaddr.IPv6;
  if (v6.isIPv4MappedAddress()) {
    return isPublicIpAddress(v6.toIPv4Address().toString());
  }
  if (v6.range() !== 'unicast') return false;
  return !BLOCKED_V6_CIDRS.some(([netAddr, prefix]) => v6.match(netAddr, prefix));
}

export function assertSafeIpAddress(rawIp: string): void {
  if (!isPublicIpAddress(rawIp)) {
    throw new Error(`Blocked unsafe IP address: ${rawIp}`);
  }
}

export function parseSafeExternalUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid external URL');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Disallowed protocol: ${parsed.protocol}`);
  }
  if (parsed.username || parsed.password) {
    throw new Error('Embedded credentials in URL are rejected');
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!host) {
    throw new Error('Empty hostname');
  }
  if (
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith('.local') ||
    host.endsWith('.localhost') ||
    host.endsWith('.internal') ||
    host.endsWith('.home.arpa')
  ) {
    throw new Error(`Blocked internal hostname: ${host}`);
  }

  if (net.isIP(host) !== 0 || ipaddr.isValid(host)) {
    assertSafeIpAddress(host);
  } else if (!host.includes('.')) {
    throw new Error(`Single-label hostname rejected: ${host}`);
  }

  return parsed;
}

export function shouldStripAuthOnRedirect(fromUrlStr: string, toUrlStr: string): boolean {
  try {
    const fromParsed = new URL(fromUrlStr);
    const toParsed = new URL(toUrlStr);
    if (fromParsed.protocol === 'https:' && toParsed.protocol === 'http:') {
      return true;
    }
    const fromHost = fromParsed.hostname.toLowerCase().replace(/\.+$/, '');
    const toHost = toParsed.hostname.toLowerCase().replace(/\.+$/, '');
    if (fromHost === toHost) return false;
    const fromEtld = psl.get(fromHost);
    const toEtld = psl.get(toHost);
    if (!fromEtld || !toEtld) return true;
    return fromEtld !== toEtld;
  } catch {
    return true;
  }
}

export function signProxyParams(
  params: Record<string, string | undefined>,
  secret: string = getProxySigningSecret()
): string {
  const canonical = JSON.stringify(
    Object.keys(params)
      .sort()
      .map((k) => [k, params[k] ?? ''])
  );
  return crypto.createHmac('sha256', secret).update(canonical).digest('hex');
}

export function verifyProxyParams(
  params: Record<string, string | undefined>,
  providedSig: string | undefined,
  secret: string = getProxySigningSecret()
): boolean {
  if (!providedSig || !/^[0-9a-f]{64}$/i.test(providedSig.trim())) {
    return false;
  }
  if (params.exp !== undefined) {
    const expMs = Number(params.exp);
    if (!Number.isFinite(expMs) || expMs < Date.now()) {
      return false;
    }
  }
  const expected = signProxyParams(params, secret);
  const a = Buffer.from(providedSig.trim().toLowerCase(), 'hex');
  const b = Buffer.from(expected, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

const FORBIDDEN_MIME_PREFIXES = [
  'text/html',
  'application/xhtml+xml',
  'image/svg+xml',
  'text/xml',
  'application/xml',
  'application/javascript',
  'text/javascript',
  'application/ecmascript'
];

const ALLOWED_MIME_PREFIXES = [
  'application/vnd.apple.mpegurl',
  'application/x-mpegurl',
  'audio/mpegurl',
  'audio/x-mpegurl',
  'video/',
  'audio/',
  'text/vtt',
  'application/x-subrip',
  'text/plain',
  'application/octet-stream',
  'binary/octet-stream',
  'image/jpeg',
  'image/png',
  'image/webp'
];

export function isAllowedProxyMimeType(contentTypeHeader: string | null | undefined): boolean {
  if (!contentTypeHeader) return true;
  const normalized = contentTypeHeader.split(';')[0]?.trim().toLowerCase() ?? '';
  if (!normalized) return true;
  if (FORBIDDEN_MIME_PREFIXES.some((bad) => normalized === bad || normalized.startsWith(bad))) {
    return false;
  }
  return ALLOWED_MIME_PREFIXES.some((ok) => normalized === ok || normalized.startsWith(ok));
}

export interface PinnedTarget {
  address: string;
  family: 4 | 6;
}

export async function resolveAndPinHost(hostname: string): Promise<PinnedTarget> {
  const clean = hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(clean) !== 0) {
    assertSafeIpAddress(clean);
    return {
      address: clean,
      family: net.isIPv6(clean) ? 6 : 4
    };
  }

  const records = await dns.lookup(clean, { all: true });
  if (!records || records.length === 0) {
    throw new Error(`DNS lookup returned no addresses for ${clean}`);
  }
  for (const rec of records) {
    assertSafeIpAddress(rec.address);
  }
  const chosen = records.find((r) => r.family === 4) ?? records[0]!;
  return {
    address: chosen.address,
    family: chosen.family === 6 ? 6 : 4
  };
}

const PINNED_AGENT_CACHE = new Map<string, Agent>();
const MAX_PINNED_AGENTS = 80;

export function createPinnedAgent(expectedHostname: string, target: PinnedTarget): Agent {
  const normalizedExpected = expectedHostname.toLowerCase().replace(/^\[|\]$/g, '');
  const key = `${normalizedExpected}|${target.address}|${target.family}`;
  const existing = PINNED_AGENT_CACHE.get(key);
  if (existing) {
    PINNED_AGENT_CACHE.delete(key);
    PINNED_AGENT_CACHE.set(key, existing);
    return existing;
  }

  if (PINNED_AGENT_CACHE.size >= MAX_PINNED_AGENTS) {
    const oldest = PINNED_AGENT_CACHE.entries().next().value;
    if (oldest) {
      PINNED_AGENT_CACHE.delete(oldest[0]);
      void oldest[1].close();
    }
  }

  const agent = new Agent({
    connect: {
      timeout: DEFAULT_TIMEOUT_MS,
      lookup: (hostname, options, callback) => {
        const cleanHost = hostname.toLowerCase().replace(/^\[|\]$/g, '');
        if (cleanHost !== normalizedExpected) {
          callback(new Error(`Host mismatch during pinned socket connect: ${cleanHost}`), '', 4);
          return;
        }
        if (options && typeof options === 'object' && options.all) {
          (callback as unknown as (err: NodeJS.ErrnoException | null, addresses: Array<{ address: string; family: number }>) => void)(
            null,
            [{ address: target.address, family: target.family }]
          );
          return;
        }
        callback(null, target.address, target.family);
      }
    }
  });
  PINNED_AGENT_CACHE.set(key, agent);
  return agent;
}

export interface SafeFetchOptions extends Omit<UndiciRequestInit, 'redirect' | 'dispatcher'> {
  timeoutMs?: number;
  pinnedOverride?: PinnedTarget;
  headers?: Record<string, string>;
}

export async function safeExternalFetch(
  rawUrl: string,
  options: SafeFetchOptions = {}
): Promise<{ response: UndiciResponse; finalUrl: string }> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  let currentUrl = parseSafeExternalUrl(rawUrl).toString();
  let headers: Record<string, string> = { ...(options.headers ?? {}) };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('Upstream timeout')), timeoutMs);

  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const parsed = parseSafeExternalUrl(currentUrl);
      const target = hop === 0 && options.pinnedOverride
        ? options.pinnedOverride
        : await resolveAndPinHost(parsed.hostname);
      assertSafeIpAddress(target.address);

      const agent = createPinnedAgent(parsed.hostname, target);
      const response = await undiciFetch(currentUrl, {
        method: options.method ?? 'GET',
        body: hop === 0 ? options.body : undefined,
        headers,
        redirect: 'manual',
        signal: controller.signal,
        dispatcher: agent
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        await response.body?.cancel().catch(() => undefined);
        if (!location) {
          throw new Error(`Redirect ${response.status} without Location header`);
        }
        const nextUrl = new URL(location, currentUrl).toString();
        if (shouldStripAuthOnRedirect(currentUrl, nextUrl)) {
          const cleaned: Record<string, string> = {};
          for (const [k, v] of Object.entries(headers)) {
            const lower = k.toLowerCase();
            if (lower !== 'authorization' && lower !== 'cookie' && lower !== 'proxy-authorization') {
              cleaned[k] = v;
            }
          }
          headers = cleaned;
        }
        currentUrl = nextUrl;
        continue;
      }

      return { response, finalUrl: currentUrl };
    }
    throw new Error('Exceeded maximum safe redirects');
  } finally {
    clearTimeout(timer);
  }
}

export async function readBoundedText(
  response: UndiciResponse,
  maxBytes: number = MAX_BUFFER_BYTES,
  timeoutMs: number = DEFAULT_TIMEOUT_MS
): Promise<string> {
  const cl = Number(response.headers.get('content-length') ?? '0');
  if (Number.isFinite(cl) && cl > maxBytes) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error(`Upstream payload exceeds ${maxBytes} bytes`);
  }
  const reader = response.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let total = 0;
  const deadline = Date.now() + timeoutMs;
  try {
    while (true) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        await reader.cancel().catch(() => undefined);
        throw new Error('Body read timeout');
      }
      let readTimer: ReturnType<typeof setTimeout> | undefined;
      const { done, value } = await Promise.race([
        reader.read().finally(() => {
          if (readTimer) clearTimeout(readTimer);
        }),
        new Promise<never>((_resolve, reject) => {
          readTimer = setTimeout(() => {
            void reader.cancel().catch(() => undefined);
            reject(new Error('Body read timeout'));
          }, remaining);
        })
      ]);
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => undefined);
          throw new Error(`Upstream stream exceeded ${maxBytes} bytes`);
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks).toString('utf8');
}
