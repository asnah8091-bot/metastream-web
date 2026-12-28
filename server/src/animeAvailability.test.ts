import { describe, expect, it } from 'vitest';
import { classifyAnimeAvailability, parseAniPmBetaServerJson } from './animeAvailability.js';

describe('animeAvailability', () => {
  it('returns UNKNOWN on Cloudflare HTML or timeout', () => {
    expect(parseAniPmBetaServerJson('<html>Attention Required!</html>')).toBeNull();
    const res = classifyAnimeAvailability({
      malId: 0,
      isUpcoming: false,
      hasTmdbMatch: false,
      hasAniZipData: false,
      aniPmAvailable: null,
      aniPmSub: null,
      aniPmDub: null,
      aniPmEpisodes: [],
      vidRiftStatusCode: null,
      nowMs: 1000
    });
    expect(res.status).toBe('UNKNOWN');
  });

  it('keeps unmapped anime PLAYABLE when AniPM or VidRift confirms it', () => {
    const viaAniPm = classifyAnimeAvailability({
      malId: 0,
      isUpcoming: false,
      hasTmdbMatch: false,
      hasAniZipData: false,
      aniPmAvailable: true,
      aniPmSub: true,
      aniPmDub: false,
      aniPmEpisodes: [1, 2],
      vidRiftStatusCode: 404,
      nowMs: 1000
    });
    expect(viaAniPm.status).toBe('PLAYABLE');
    expect(viaAniPm.hasSub).toBe(true);
    expect(viaAniPm.hasDub).toBe(false);

    const viaVidRift = classifyAnimeAvailability({
      malId: 0,
      isUpcoming: false,
      hasTmdbMatch: false,
      hasAniZipData: false,
      aniPmAvailable: false,
      aniPmSub: false,
      aniPmDub: false,
      aniPmEpisodes: [],
      vidRiftStatusCode: 200,
      nowMs: 1000
    });
    expect(viaVidRift.status).toBe('PLAYABLE');
  });

  it('returns NO_STREAM_CONFIRMED only when all independent signals are missing', () => {
    const res = classifyAnimeAvailability({
      malId: 0,
      isUpcoming: false,
      hasTmdbMatch: false,
      hasAniZipData: false,
      aniPmAvailable: false,
      aniPmSub: false,
      aniPmDub: false,
      aniPmEpisodes: [],
      vidRiftStatusCode: 404,
      nowMs: 1000
    });
    expect(res.status).toBe('NO_STREAM_CONFIRMED');
  });

  it('never marks a mapped MAL title as NO_STREAM_CONFIRMED on server outage', () => {
    const res = classifyAnimeAvailability({
      malId: 443,
      isUpcoming: false,
      hasTmdbMatch: false,
      hasAniZipData: false,
      aniPmAvailable: false,
      aniPmSub: false,
      aniPmDub: false,
      aniPmEpisodes: [],
      vidRiftStatusCode: 404,
      nowMs: 1000
    });
    expect(res.status).toBe('UNKNOWN');
  });
});
