import { describe, it, expect } from 'vitest';
import {
  isCamQuality,
  getQualityBadge,
  classifyResolutionTier,
  getTorrentQualityLabel,
  isUpcomingMedia,
  isOngoingSeriesItem,
  isRecentlyAddedItem,
  formatReleaseDisplayDate,
  srtToWebVtt,
  projectWeekdayIntoWindow,
  buildCalendarRows,
  hasEmoji,
  parseCommaSeparatedYears,
  mergeMultiYearResults,
  getServerCapabilityTag,
  dedupeWatchHistoryEntries,
  isManualOnlyServer,
  buildServerUrl,
  filterAnimeServersForDub,
  resolveEmbedSandbox,
  POPUP_BLOCKING_SANDBOX
} from './mediaHelpers.js';
import { LEGAL_LAST_UPDATED, LEGAL_SECTIONS, normalizeLegalTab } from './legal.js';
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

  it('parses and merges multi-year results matching Android sort modes', () => {
    expect(parseCommaSeparatedYears('2024', '2026,2024,2025,bad,2025')).toEqual([2026, 2025, 2024]);
    const list2026 = [
      { id: 1, tmdbId: 1, title: 'A26', mediaType: 'MOVIE' as const, voteAverage: 7.2, releaseDate: '2026-03-01' },
      { id: 2, tmdbId: 2, title: 'B26', mediaType: 'MOVIE' as const, voteAverage: 9.0, releaseDate: '2026-01-10' }
    ];
    const list2024 = [
      { id: 1, tmdbId: 1, title: 'A26 dup', mediaType: 'MOVIE' as const, voteAverage: 7.2, releaseDate: '2026-03-01' },
      { id: 3, tmdbId: 3, title: 'C24', mediaType: 'MOVIE' as const, voteAverage: 8.5, releaseDate: '2024-08-15' }
    ];
    expect(mergeMultiYearResults([list2026, list2024], 'POPULAR').map((m) => m.tmdbId)).toEqual([1, 2, 3]);
    expect(mergeMultiYearResults([list2026, list2024], 'TOP_RATED').map((m) => m.tmdbId)).toEqual([2, 3, 1]);
    expect(mergeMultiYearResults([list2026, list2024], 'LATEST').map((m) => m.tmdbId)).toEqual([1, 2, 3]);
  });

  it('exposes complete zero-emoji combined legal sections matching Android', () => {
    expect(LEGAL_LAST_UPDATED).toBe('2026-12-17');
    expect(LEGAL_SECTIONS).toHaveLength(5);
    expect(normalizeLegalTab('DMCA')).toBe('dmca');
    expect(normalizeLegalTab('unknown')).toBe('all');
    for (const sec of LEGAL_SECTIONS) {
      expect(hasEmoji(sec.title)).toBe(false);
      expect(hasEmoji(sec.summary)).toBe(false);
      expect(sec.bullets.every((b) => !hasEmoji(b))).toBe(true);
    }
  });

  it('computes upcoming, ongoing, and recently added badges identically to Android', () => {
    const refMs = Date.parse('2026-12-17T12:00:00Z');
    expect(isUpcomingMedia({ releaseDate: '2026-12-25' }, refMs)).toBe(true);
    expect(isUpcomingMedia({ releaseDate: '2026-12-17' }, refMs)).toBe(false);
    expect(formatReleaseDisplayDate('2026-12-25')).toBe('Dec 25, 2026');

    expect(isRecentlyAddedItem({ mediaType: 'MOVIE', releaseDate: '2026-12-16' }, refMs)).toBe(true);
    expect(isRecentlyAddedItem({ mediaType: 'MOVIE', releaseDate: '2026-12-08' }, refMs)).toBe(false);
    expect(isRecentlyAddedItem({ mediaType: 'TV', releaseDate: '2020-01-01', latestEpisodeAirDate: '2026-12-15' }, refMs)).toBe(true);
    expect(isRecentlyAddedItem({ mediaType: 'MOVIE', releaseDate: '2026-12-25' }, refMs)).toBe(false);

    expect(isOngoingSeriesItem({ mediaType: 'TV', releaseDate: '2023-05-01', isOngoing: true }, refMs)).toBe(true);
    expect(isOngoingSeriesItem({ mediaType: 'TV', releaseDate: '2023-05-01', status: 'Ended', isOngoing: true }, refMs)).toBe(false);
    expect(isOngoingSeriesItem({ mediaType: 'MOVIE', releaseDate: '2026-12-16', isOngoing: true }, refMs)).toBe(false);
  });

  it('includes KeepFast server in STREAM_SERVERS matching Android', () => {
    const keepFast = STREAM_SERVERS.find((s) => s.name === 'KeepFast');
    expect(keepFast).toBeDefined();
    expect(keepFast?.primaryDomain).toBe('keepfast.st');
    expect(keepFast?.template).toBe('https://{domain}/embed/movie/{id}');
  });

  it('derives Android-matched server capability tags and deduplicates series watch history', () => {
    expect(getServerCapabilityTag('VidLink', 'vidlink.pro')).toBe('Fast DASH');
    expect(getServerCapabilityTag('KeepFast', 'keepfast.st')).toBe('HD Stream');
    expect(getServerCapabilityTag('Vivarium', 'vivarium.st')).toBe('Multi-Host');
    expect(getServerCapabilityTag('Anixo (Dub)', 'anixo.buzz', true)).toBe('Dub');

    const deduped = dedupeWatchHistoryEntries([
      { mediaId: 95479, tmdbId: 95479, aniListId: 145064, mediaType: 'ANIME', title: 'JUJUTSU KAISEN', seasonNumber: 2, episodeNumber: 3 },
      { mediaId: 145064, tmdbId: 0, aniListId: 145064, mediaType: 'ANIME', title: 'JUJUTSU KAISEN', seasonNumber: 2, episodeNumber: 2 },
      { mediaId: 95479, tmdbId: 95479, aniListId: 0, mediaType: 'TV', title: 'JUJUTSU KAISEN', seasonNumber: 2, episodeNumber: 1 },
      { mediaId: 550, tmdbId: 550, mediaType: 'MOVIE', title: 'Fight Club', seasonNumber: 0, episodeNumber: 0 }
    ]);
    expect(deduped).toHaveLength(2);
    expect(deduped[0]?.episodeNumber).toBe(3);
    expect(deduped[1]?.title).toBe('Fight Club');
  });

  it('marks Vivarium as manual-only while keeping it in STREAM_SERVERS for the Servers menu', () => {
    const vivarium = STREAM_SERVERS.find((s) => s.name === 'Vivarium');
    expect(vivarium).toBeDefined();
    expect(vivarium?.manualOnly).toBe(true);
    expect(isManualOnlyServer(vivarium)).toBe(true);
    expect(isManualOnlyServer(STREAM_SERVERS.find((s) => s.name === 'VidLink'))).toBe(false);
  });

  it('includes AniPM AniList and MyAnimeList servers strictly in ANIME_SERVERS with publishable key', () => {
    expect(STREAM_SERVERS.some((s) => s.primaryDomain === 'ani.pm')).toBe(false);
    for (const name of ['AniPM (AniList)', 'AniPM (MAL)', 'AniPM (AniList) (Dub)', 'AniPM (MAL) (Dub)']) {
      const server = ANIME_SERVERS.find((s) => s.name === name && s.primaryDomain === 'ani.pm');
      expect(server).toBeDefined();
      expect(server?.template).toContain('?key=pk_live_Qa4tsXOednAahCovyZ9lPB22');
    }
  });

  it('includes VidRift for movies, TV, and anime with AniList and TMDB fallback', () => {
    const vidRift = STREAM_SERVERS.find((s) => s.name === 'VidRift');
    expect(vidRift?.primaryDomain).toBe('embed.vidrift.net');
    expect(getServerCapabilityTag('VidRift', 'embed.vidrift.net')).toBe('Multi-Host');
    expect(buildServerUrl(vidRift!.template, vidRift!.primaryDomain, { id: 550 })).toBe('https://embed.vidrift.net/embed/movie/550');

    const animeSub = ANIME_SERVERS.find((s) => s.name === 'VidRift (AniList)');
    const animeDub = ANIME_SERVERS.find((s) => s.name === 'VidRift (AniList) (Dub)');
    expect(animeSub?.primaryDomain).toBe('embed.vidrift.net');
    expect(animeDub?.isDub).toBe(true);
    expect(buildServerUrl(animeSub!.template, animeSub!.primaryDomain, { id: 209867, aniListId: 154587, ep: 2 })).toBe('https://embed.vidrift.net/embed/anilist/154587/2');
    expect(buildServerUrl(animeDub!.template, animeDub!.primaryDomain, { id: 209867, aniListId: 0, season: 1, ep: 2 })).toBe('https://embed.vidrift.net/embed/tv/209867/1/2?dub=1');
  });

  it('applies popup-blocking sandbox only to verified sandbox-compatible hosts', () => {
    expect(resolveEmbedSandbox('https://1337embed.wtf/embed/movie/550')).toBe(POPUP_BLOCKING_SANDBOX);
    expect(resolveEmbedSandbox('https://vidsrc.pm/embed/movie/550')).toBe(POPUP_BLOCKING_SANDBOX);
    expect(resolveEmbedSandbox('https://player.smashystream.com/movie/550')).toBe(POPUP_BLOCKING_SANDBOX);
    expect(POPUP_BLOCKING_SANDBOX).not.toContain('allow-popups');
    expect(resolveEmbedSandbox('https://2embed.cc/embed/550')).toBeUndefined();
    expect(resolveEmbedSandbox('https://vidlink.pro/movie/550')).toBeUndefined();
    expect(resolveEmbedSandbox('https://vidsrc.su/embed/movie/550')).toBeUndefined();
    expect(resolveEmbedSandbox('https://anixo.buzz/embed?mal=52991&ep=1&dub=0&server=1')).toBeUndefined();
    expect(resolveEmbedSandbox('https://embed.vidrift.net/embed/movie/550')).toBeUndefined();
    expect(resolveEmbedSandbox('https://keepfast.st/embed/movie/550')).toBeUndefined();
    expect(resolveEmbedSandbox('https://ani.pm/embed/ani/154587/1/sub')).toBeUndefined();
  });

  it('hides Dub anime servers only when hasDub is confirmed false', () => {
    const sample = [
      { name: '1337embed (AniList)', isDub: false },
      { name: 'AniPM (AniList)', isDub: false },
      { name: '1337embed (AniList) (Dub)', isDub: true },
      { name: 'AniPM (AniList) (Dub)', isDub: true }
    ];
    expect(filterAnimeServersForDub(sample, true, true, false).map((s) => s.name)).toEqual([
      '1337embed (AniList)',
      'AniPM (AniList)'
    ]);
    expect(filterAnimeServersForDub(sample, true, false, false).map((s) => s.name)).toEqual([
      '1337embed (AniList)',
      'AniPM (AniList)'
    ]);
    expect(filterAnimeServersForDub(sample, true, true, null).map((s) => s.name)).toEqual([
      '1337embed (AniList) (Dub)',
      'AniPM (AniList) (Dub)'
    ]);
    expect(filterAnimeServersForDub(sample, true, true, true).map((s) => s.name)).toEqual([
      '1337embed (AniList) (Dub)',
      'AniPM (AniList) (Dub)'
    ]);
  });
});
