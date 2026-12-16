import { describe, it, expect } from 'vitest';
import {
  isCamQuality,
  getQualityBadge,
  classifyResolutionTier,
  getTorrentQualityLabel,
  srtToWebVtt,
  projectWeekdayIntoWindow,
  buildCalendarRows,
  hasEmoji
} from './mediaHelpers.js';
import {
  TOKENS,
  STREAMING_PLATFORMS,
  CONTENT_COUNTRIES,
  STREAM_SERVERS,
  ANIME_SERVERS,
  SUBTITLE_STYLE_PRESETS
} from './registries.js';

describe('shared registries and media helpers parity', () => {
  it('loads synced tokens and Android registries accurately', () => {
    expect(TOKENS.token_bg).toBe('#060A14');
    expect(TOKENS.token_red).toBe('#FF1F2E');
    expect(TOKENS.token_cyan).toBe('#19C6E6');
    expect(STREAMING_PLATFORMS.length).toBe(8);
    expect(CONTENT_COUNTRIES[0]?.code).toBe('IN');
    expect(STREAM_SERVERS.some((s) => s.primaryDomain.includes('vivarium.st'))).toBe(true);
    expect(ANIME_SERVERS.some((s) => s.name.includes('(Dub)'))).toBe(true);
    expect(SUBTITLE_STYLE_PRESETS.length).toBe(4);
  });

  it('computes 4K/CAM/resolution tiers identically to Android', () => {
    expect(classifyResolutionTier(1920, 800)).toBe(1080);
    expect(classifyResolutionTier(3840, 2160)).toBe(2160);
    expect(getTorrentQualityLabel('Movie.2026.2160p.WEB-DL')).toBe('4K');
    expect(getTorrentQualityLabel('Movie.2026.HDCAM.x264')).toBe('CAM');
    expect(getTorrentQualityLabel('Show.S01E01.1080p.WEB.H264')).toBe('1080p');
    expect(getQualityBadge({ tmdbId: 1, title: 'T', mediaType: 'MOVIE', quality: '2160p UHD' })).toBe('4K UHD');
    const todayIso = new Date().toISOString().slice(0, 10);
    expect(isCamQuality({ tmdbId: 2, title: 'Cinema', mediaType: 'MOVIE', releaseDate: todayIso, isOtt: false })).toBe(true);
    expect(isCamQuality({ tmdbId: 3, title: 'OTT', mediaType: 'MOVIE', releaseDate: todayIso, isOtt: true })).toBe(false);
  });

  it('converts SRT timestamps to WebVTT cleanly and checks zero emojis', () => {
    const vtt = srtToWebVtt('1\r\n00:00:01,250 --> 00:00:03,500\r\nHello');
    expect(vtt.startsWith('WEBVTT')).toBe(true);
    expect(vtt).toContain('00:00:01.250 --> 00:00:03.500');
    expect(hasEmoji('Clean text 1080p')).toBe(false);
  });

  it('groups release calendar rows accurately', () => {
    const today = '2026-12-09';
    const tomorrow = '2026-12-10';
    const projected = projectWeekdayIntoWindow('2026-10-01', today, '2026-12-16');
    expect(projected).not.toBeNull();
    expect(projectWeekdayIntoWindow('bad', today, '2026-12-16')).toBeNull();

    const rows = buildCalendarRows(
      [
        {
          id: '1',
          title: 'Show A',
          mediaItem: { tmdbId: 1, title: 'Show A', mediaType: 'TV' },
          airDate: today,
          timeLabel: 'TV',
          episodeLabel: 'S1:E1',
          category: 'TV',
          seasonNumber: 1,
          episodeNumber: 1
        },
        {
          id: '2',
          title: 'Anime B',
          mediaItem: { tmdbId: 0, aniListId: 2, title: 'Anime B', mediaType: 'TV' },
          airDate: tomorrow,
          timeLabel: '21:00',
          episodeLabel: 'Ep 5',
          category: 'ANIME',
          seasonNumber: 1,
          episodeNumber: 5
        }
      ],
      'ANIME',
      today
    );
    expect(rows.length).toBe(2);
    expect(rows[0]?.kind).toBe('header');
    expect(rows[1]?.kind).toBe('entry');
  });
});
