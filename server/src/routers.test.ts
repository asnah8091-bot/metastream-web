import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './index.js';
import { parseOpenSubtitlesV3Tracks } from './subtitlesAndSkipRouter.js';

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

    const pinnedAnime = await fetch(`${baseUrl}/api/streams/resolve?tmdbId=0&mediaType=ANIME&season=1&episode=1&malId=16498&aniListId=16498&server=${encodeURIComponent('VidRift (AniList)')}`);
    expect(pinnedAnime.status).toBe(200);
    const pinnedBody = await pinnedAnime.json() as { mode: string; serverName: string; embedUrl: string };
    expect(pinnedBody.mode).toBe('embed');
    expect(pinnedBody.serverName).toBe('VidRift (AniList)');
    expect(pinnedBody.embedUrl).toContain('embed.vidrift.net');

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

  it('parses and filters OpenSubtitles v3 tracks and handles empty subtitle search', async () => {
    const sample = [
      { id: '1', url: 'https://subs.example.com/en1.srt', lang: 'eng', movieReleaseName: '1080p.WEB' },
      { id: '2', url: 'https://subs.example.com/hi1.srt', lang: 'hin', subtitleFileName: 'movie.hi.srt' },
      { id: '3', url: 'http://127.0.0.1/evil.srt', lang: 'eng', subtitleFileName: 'bad.srt' },
      { id: '4', url: 'https://subs.example.com/hi2.vtt', lang: 'hin', subtitleFileName: 'movie2.hi.vtt' }
    ];
    const allTracks = parseOpenSubtitlesV3Tracks(sample);
    expect(allTracks.length).toBe(3);
    expect(allTracks[0]!.language).toBe('en');
    expect(allTracks[0]!.vttProxyUrl).toContain('/api/subtitles/vtt?url=');
    expect(allTracks[0]!.vttProxyUrl).toContain('&sig=');

    const hindiOnly = parseOpenSubtitlesV3Tracks(sample, 'hi');
    expect(hindiOnly.length).toBe(2);
    expect(hindiOnly.every((t) => t.language === 'hi')).toBe(true);
    expect(hindiOnly.some((t) => t.mimeType === 'text/vtt')).toBe(true);

    const emptySearch = await fetch(`${baseUrl}/api/subtitles/search`);
    expect(emptySearch.status).toBe(200);
    const body = await emptySearch.json() as { tracks: unknown[]; imdbId: string };
    expect(body).toEqual({ tracks: [], imdbId: '' });
  });

  it('excludes manual-only Vivarium from Auto stream resolution while keeping it selectable in availableServers', async () => {
    const autoMovie = await fetch(`${baseUrl}/api/streams/resolve?tmdbId=550&mediaType=MOVIE`);
    expect(autoMovie.status).toBe(200);
    const autoBody = await autoMovie.json() as {
      serverName: string;
      availableServers: Array<{ name: string; manualOnly?: boolean }>;
    };
    expect(autoBody.serverName).not.toBe('Vivarium');
    const vivEntry = autoBody.availableServers.find((s) => s.name === 'Vivarium');
    expect(vivEntry?.manualOnly).toBe(true);

    const manualVivarium = await fetch(`${baseUrl}/api/streams/resolve?tmdbId=550&mediaType=MOVIE&server=${encodeURIComponent('Vivarium')}`);
    expect(manualVivarium.status).toBe(200);
    const manualBody = await manualVivarium.json() as { serverName: string; embedUrl: string };
    expect(manualBody.serverName).toBe('Vivarium');
    expect(manualBody.embedUrl).toContain('vivarium.st');
  });

  it('resolves AniPM AniList and MyAnimeList anime-only servers cleanly', async () => {
    const movieCheck = await fetch(`${baseUrl}/api/streams/resolve?tmdbId=550&mediaType=MOVIE`);
    const movieBody = await movieCheck.json() as { availableServers: Array<{ primaryDomain: string }> };
    expect(movieBody.availableServers.some((s) => s.primaryDomain === 'ani.pm')).toBe(false);

    const aniSub = await fetch(`${baseUrl}/api/streams/resolve?tmdbId=0&mediaType=ANIME&season=1&episode=2&malId=52991&aniListId=154587&server=${encodeURIComponent('AniPM (AniList)')}`);
    expect(aniSub.status).toBe(200);
    const aniSubBody = await aniSub.json() as { embedUrl: string; serverName: string };
    expect(aniSubBody.serverName).toBe('AniPM (AniList)');
    expect(aniSubBody.embedUrl).toBe('https://ani.pm/embed/ani/154587/2/sub?key=pk_live_Qa4tsXOednAahCovyZ9lPB22');

    const malDub = await fetch(`${baseUrl}/api/streams/resolve?tmdbId=0&mediaType=ANIME&season=1&episode=3&malId=52991&aniListId=154587&dub=true&server=${encodeURIComponent('AniPM (MAL) (Dub)')}`);
    expect(malDub.status).toBe(200);
    const malDubBody = await malDub.json() as { embedUrl: string; serverName: string };
    expect(malDubBody.serverName).toBe('AniPM (MAL) (Dub)');
    expect(malDubBody.embedUrl).toBe('https://ani.pm/embed/mal/52991/3/dub?key=pk_live_Qa4tsXOednAahCovyZ9lPB22');

    const defaultSub = await fetch(`${baseUrl}/api/streams/resolve?tmdbId=0&mediaType=ANIME&season=1&episode=1&malId=52991&aniListId=154587`);
    const defaultSubBody = await defaultSub.json() as { serverName: string; embedUrl: string; availableServers: Array<{ name: string }> };
    expect(defaultSubBody.serverName).toBe('1337embed (AniList)');
    expect(defaultSubBody.embedUrl).toBe('https://1337embed.wtf/embed/anime/154587/1');
    expect(defaultSubBody.availableServers.map((s) => s.name)).toEqual([
      '1337embed (AniList)',
      'AniPM (AniList)',
      'AniPM (MAL)',
      'VidRift (AniList)',
      '1337embed (AniList) (Dub)',
      'AniPM (AniList) (Dub)',
      'AniPM (MAL) (Dub)',
      'VidRift (AniList) (Dub)'
    ]);

    const malOnlySub = await fetch(`${baseUrl}/api/streams/resolve?tmdbId=0&mediaType=ANIME&season=1&episode=1&malId=52991&aniListId=0`);
    const malOnlyBody = await malOnlySub.json() as { serverName: string };
    expect(malOnlyBody.serverName).not.toBe('1337embed (AniList)');

    const defaultDub = await fetch(`${baseUrl}/api/streams/resolve?tmdbId=0&mediaType=ANIME&season=1&episode=1&malId=52991&aniListId=154587&dub=true`);
    const defaultDubBody = await defaultDub.json() as { serverName: string; embedUrl: string };
    expect(defaultDubBody.serverName).toBe('1337embed (AniList) (Dub)');
    expect(defaultDubBody.embedUrl).toBe('https://1337embed.wtf/embed/anime/154587/1?audio=dub');

    const movieDefault = await fetch(`${baseUrl}/api/streams/resolve?tmdbId=550&mediaType=MOVIE`);
    const movieDefaultBody = await movieDefault.json() as { serverName: string; embedUrl: string };
    expect(movieDefaultBody.serverName).toBe('1337embed');
    expect(movieDefaultBody.embedUrl).toBe('https://1337embed.wtf/embed/movie/550');

    const tvDefault = await fetch(`${baseUrl}/api/streams/resolve?tmdbId=1396&mediaType=TV&season=1&episode=1`);
    const tvDefaultBody = await tvDefault.json() as { serverName: string; embedUrl: string };
    expect(tvDefaultBody.serverName).toBe('1337embed');
    expect(tvDefaultBody.embedUrl).toBe('https://1337embed.wtf/embed/series/1396/1/1');
  });

  it('resolves VidRift for movies, TV shows, and anime cleanly', async () => {
    const movieRes = await fetch(`${baseUrl}/api/streams/resolve?tmdbId=550&mediaType=MOVIE&server=VidRift`);
    expect(movieRes.status).toBe(200);
    const movieBody = await movieRes.json() as { embedUrl: string; serverName: string };
    expect(movieBody.serverName).toBe('VidRift');
    expect(movieBody.embedUrl).toBe('https://embed.vidrift.net/embed/movie/550');

    const tvRes = await fetch(`${baseUrl}/api/streams/resolve?tmdbId=1402&mediaType=TV&season=1&episode=1&server=VidRift`);
    expect(tvRes.status).toBe(200);
    const tvBody = await tvRes.json() as { embedUrl: string; serverName: string };
    expect(tvBody.embedUrl).toBe('https://embed.vidrift.net/embed/tv/1402/1/1');

    const animeRes = await fetch(`${baseUrl}/api/streams/resolve?tmdbId=209867&mediaType=ANIME&season=1&episode=2&aniListId=154587&dub=true&server=${encodeURIComponent('VidRift (AniList) (Dub)')}`);
    expect(animeRes.status).toBe(200);
    const animeBody = await animeRes.json() as { embedUrl: string; serverName: string };
    expect(animeBody.serverName).toBe('VidRift (AniList) (Dub)');
    expect(animeBody.embedUrl).toBe('https://embed.vidrift.net/embed/anilist/154587/2?dub=1');
  });
});
