const STORAGE_KEY = 'metastream_dead_servers_v1';
const TTL_MS = 48 * 60 * 60 * 1000;

type DeadServerMap = Record<string, number>;

function normalizeDomain(domain: string): string {
  return domain.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0] || '';
}

function readMap(): DeadServerMap {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as DeadServerMap) : {};
  } catch {
    return {};
  }
}

function writeMap(map: DeadServerMap, nowMs: number): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const pruned: DeadServerMap = {};
    for (const [k, exp] of Object.entries(map)) {
      if (typeof exp === 'number' && exp > nowMs) pruned[k] = exp;
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(pruned));
  } catch {
    // ignore storage quota errors
  }
}

export function buildServerCooldownKey(domain: string, titleKey: string): string {
  return `${normalizeDomain(domain)}|${titleKey}`;
}

export function recordTitleUnavailable(domain: string, titleKey: string, nowMs = Date.now()): void {
  const dom = normalizeDomain(domain);
  if (!dom || !titleKey) return;
  const map = readMap();
  map[buildServerCooldownKey(dom, titleKey)] = nowMs + TTL_MS;
  writeMap(map, nowMs);
}

export function isTitleUnavailable(domain: string, titleKey: string, nowMs = Date.now()): boolean {
  const dom = normalizeDomain(domain);
  if (!dom || !titleKey) return false;
  const exp = readMap()[buildServerCooldownKey(dom, titleKey)];
  return typeof exp === 'number' && exp > nowMs;
}

export function clearTitleUnavailable(domain: string, titleKey: string): void {
  const dom = normalizeDomain(domain);
  if (!dom || !titleKey) return;
  const map = readMap();
  delete map[buildServerCooldownKey(dom, titleKey)];
  writeMap(map, Date.now());
}

export function pickNextHealthyServer<T extends { name: string; primaryDomain: string }>(
  servers: T[],
  titleKey: string,
  excludeName: string,
  failedNames: string[],
  nowMs = Date.now()
): T | undefined {
  const notExcluded = servers.filter((s) => s.name !== excludeName && !failedNames.includes(s.name));
  const healthy = notExcluded.filter((s) => !isTitleUnavailable(s.primaryDomain, titleKey, nowMs));
  return healthy[0] ?? notExcluded[0] ?? servers.find((s) => s.name !== excludeName);
}
