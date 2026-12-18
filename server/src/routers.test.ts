import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './index.js';

describe('server API routes and embed-only stream resolution', () => {
  let server: http.Server;
  let baseUrl: string;

  beforeAll(async () => {
    const app = createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  });

  it('returns healthy status without leaking secrets', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    expect(res.status).toBe(200);
    const body = await res.json() as { status: string; service: string };
    expect(body.status).toBe('ok');
    expect(body.service).toBe('metaserch-relay');
  });

  it('disables /api/proxy video relay and protects /api/subtitles/vtt with 403', async () => {
    const proxyRes = await fetch(`${baseUrl}/api/proxy?url=${encodeURIComponent('https://example.com/test.m3u8')}`);
    expect(proxyRes.status).toBe(404);

    const subUnsigned = await fetch(`${baseUrl}/api/subtitles/vtt?url=${encodeURIComponent('https://example.com/en.srt')}`);
    expect(subUnsigned.status).toBe(403);
  });

  it('resolves anime and movies to embed-only URLs without direct proxying', async () => {
    const defaultAnime = await fetch(`${baseUrl}/api/streams/resolve?tmdbId=0&mediaType=ANIME&season=1&episode=1&malId=16498&aniListId=16498`);
    expect(defaultAnime.status).toBe(200);
    const defaultBody = await defaultAnime.json() as { mode: string; direct?: unknown; embedUrl: string };
    expect(defaultBody.mode).toBe('embed');
    expect(defaultBody.direct).toBeUndefined();
    expect(defaultBody.embedUrl).toMatch(/^https:\/\//);

    const pinnedAnime = await fetch(`${baseUrl}/api/streams/resolve?tmdbId=0&mediaType=ANIME&season=1&episode=1&malId=16498&aniListId=16498&server=${encodeURIComponent('MegaPlay')}`);
    expect(pinnedAnime.status).toBe(200);
    const pinnedBody = await pinnedAnime.json() as { mode: string; serverName: string; embedUrl: string };
    expect(pinnedBody.mode).toBe('embed');
    expect(pinnedBody.serverName).toBe('MegaPlay');
    expect(pinnedBody.embedUrl).toContain('megaplay');

    const keepFastMovie = await fetch(`${baseUrl}/api/streams/resolve?tmdbId=550&mediaType=MOVIE&server=${encodeURIComponent('KeepFast')}`);
    expect(keepFastMovie.status).toBe(200);
    const keepFastMovieBody = await keepFastMovie.json() as { mode: string; serverName: string; embedUrl: string };
    expect(keepFastMovieBody.mode).toBe('embed');
    expect(keepFastMovieBody.serverName).toBe('KeepFast');
    expect(keepFastMovieBody.embedUrl).toBe('https://keepfast.st/embed/movie/550');

    const keepFastTv = await fetch(`${baseUrl}/api/streams/resolve?tmdbId=1399&mediaType=TV&season=1&episode=2&server=${encodeURIComponent('KeepFast')}`);
    expect(keepFastTv.status).toBe(200);
    const keepFastTvBody = await keepFastTv.json() as { mode: string; serverName: string; embedUrl: string };
    expect(keepFastTvBody.mode).toBe('embed');
    expect(keepFastTvBody.serverName).toBe('KeepFast');
    expect(keepFastTvBody.embedUrl).toBe('https://keepfast.st/embed/tv/1399/1/2');

    const crossProtoCors = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: baseUrl.replace('http://', 'https://') }
    });
    expect(crossProtoCors.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('omits upgrade-insecure-requests and HSTS on local HTTP but keeps them on HTTPS', async () => {
    const httpRes = await fetch(`${baseUrl}/api/health`);
    expect(httpRes.headers.get('content-security-policy')).not.toContain('upgrade-insecure-requests');
    expect(httpRes.headers.get('strict-transport-security')).toBeNull();

    const httpsRes = await fetch(`${baseUrl}/api/health`, {
      headers: { 'X-Forwarded-Proto': 'https' }
    });
    expect(httpsRes.headers.get('content-security-policy')).toContain('upgrade-insecure-requests');
    expect(httpsRes.headers.get('strict-transport-security')).toBeTruthy();
  });
});
