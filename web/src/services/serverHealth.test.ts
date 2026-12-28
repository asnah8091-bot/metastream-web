import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearTitleUnavailable,
  isTitleUnavailable,
  pickNextHealthyServer,
  recordTitleUnavailable
} from './serverHealth';

describe('serverHealth per-title cooldown', () => {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); }
  };

  afterEach(() => {
    store.clear();
    vi.unstubAllGlobals();
  });

  it('skips dead servers per title and expires after 48h', () => {
    vi.stubGlobal('localStorage', mockStorage);
    const t0 = 1_000_000;
    const servers = [
      { name: 'AniPM (AniList)', primaryDomain: 'ani.pm' },
      { name: 'AniPM (MAL)', primaryDomain: 'ani.pm' },
      { name: 'VidRift (AniList)', primaryDomain: 'embed.vidrift.net' }
    ];
    recordTitleUnavailable('ani.pm', 'anime:154587:s1e1:sub', t0);
    expect(isTitleUnavailable('ani.pm', 'anime:154587:s1e1:sub', t0 + 1000)).toBe(true);
    expect(isTitleUnavailable('ani.pm', 'anime:195:s1e1:sub', t0 + 1000)).toBe(false);

    const next = pickNextHealthyServer(servers, 'anime:154587:s1e1:sub', 'AniPM (AniList)', [], t0 + 1000);
    expect(next?.name).toBe('VidRift (AniList)');

    const after49h = t0 + 49 * 60 * 60 * 1000;
    expect(isTitleUnavailable('ani.pm', 'anime:154587:s1e1:sub', after49h)).toBe(false);

    clearTitleUnavailable('ani.pm', 'anime:154587:s1e1:sub');
    expect(isTitleUnavailable('ani.pm', 'anime:154587:s1e1:sub', t0 + 1000)).toBe(false);
  });
});
