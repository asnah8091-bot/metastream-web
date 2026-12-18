// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import type { MediaItem } from '@metaserch/shared';
import {
  exportAppBackupJson,
  generateUserId,
  importAppBackupJson,
  loadStoreState,
  resetStoreForTest,
  saveStoreState,
  toggleFavoriteItem,
  toggleWatchLaterItem,
  upsertWatchHistory
} from './store';

const SAMPLE_MOVIE: MediaItem = {
  id: 550,
  tmdbId: 550,
  title: 'Fight Club',
  overview: 'A ticking-time-bomb insomniac.',
  posterUrl: 'https://image.tmdb.org/t/p/w500/pB8BM7pdSp6B6Ih7QZ4DrQ3PmJK.jpg',
  backdropUrl: 'https://image.tmdb.org/t/p/w1280/hZkgoQYus5vegHoetLkCJzb17zJ.jpg',
  releaseDate: '1999-10-15',
  voteAverage: 8.4,
  voteCount: 28000,
  mediaType: 'MOVIE',
  genres: ['Drama'],
  popularity: 85
};

describe('web local store and backup portability', () => {
  beforeEach(() => {
    localStorage.clear();
    resetStoreForTest();
  });

  it('generates and persists an MS-xxxxxxxx user ID with zero emojis', () => {
    const id = generateUserId();
    expect(id).toMatch(/^MS-[A-Z0-9]{8}$/);
    const state = loadStoreState();
    expect(state.preferences.userId).toMatch(/^MS-[A-Z0-9]{8}$/);
    expect(state.preferences.region).toBe('IN');
  });

  it('toggles watch later & favorites and upserts resume watch history', () => {
    let state = toggleWatchLaterItem(SAMPLE_MOVIE);
    expect(state.watchLater).toHaveLength(1);
    state = toggleFavoriteItem(SAMPLE_MOVIE);
    expect(state.favorites).toHaveLength(1);

    state = upsertWatchHistory({
      mediaId: 550,
      tmdbId: 550,
      mediaType: 'MOVIE',
      title: 'Fight Club',
      posterUrl: SAMPLE_MOVIE.posterUrl,
      backdropUrl: SAMPLE_MOVIE.backdropUrl,
      seasonNumber: 0,
      episodeNumber: 0,
      positionMs: 120_000,
      durationMs: 7_200_000,
      updatedAt: 1000
    });
    expect(state.watchHistory[0]?.positionMs).toBe(120_000);

    state = toggleWatchLaterItem(SAMPLE_MOVIE);
    expect(state.watchLater).toHaveLength(0);
  });

  it('roundtrips full JSON state backup cleanly for iOS PWA storage migration', () => {
    const seeded = loadStoreState();
    saveStoreState({
      ...seeded,
      preferences: { ...seeded.preferences, userId: 'MS-AB12CD34', region: 'US' },
      watchLater: [SAMPLE_MOVIE]
    });
    const backupText = exportAppBackupJson();

    localStorage.clear();
    resetStoreForTest();

    const restored = importAppBackupJson(backupText);
    expect(restored.preferences.userId).toBe('MS-AB12CD34');
    expect(restored.preferences.region).toBe('US');
    expect(restored.watchLater).toHaveLength(1);
    expect(restored.watchLater[0]?.title).toBe('Fight Club');
  });

  it('replaces existing TV watch history entry in-place when advancing episodes', () => {
    upsertWatchHistory({
      mediaId: 256726,
      tmdbId: 256726,
      mediaType: 'TV',
      title: 'Tantara',
      posterUrl: '',
      backdropUrl: '',
      seasonNumber: 1,
      episodeNumber: 1,
      positionMs: 1000,
      durationMs: 100_000,
      updatedAt: 1000
    });
    const next = upsertWatchHistory({
      mediaId: 256726,
      tmdbId: 256726,
      mediaType: 'TV',
      title: 'Tantara',
      posterUrl: '',
      backdropUrl: '',
      seasonNumber: 1,
      episodeNumber: 2,
      positionMs: 2000,
      durationMs: 100_000,
      updatedAt: 2000
    });
    expect(next.watchHistory).toHaveLength(1);
    expect(next.watchHistory[0]?.episodeNumber).toBe(2);
  });

  it('deduplicates anime watch history when tmdbId and aniListId mix across episodes', () => {
    upsertWatchHistory({
      mediaId: 95479,
      tmdbId: 95479,
      mediaType: 'TV',
      title: 'JUJUTSU KAISEN',
      posterUrl: '',
      backdropUrl: '',
      seasonNumber: 2,
      episodeNumber: 1,
      positionMs: 1000,
      durationMs: 100_000,
      updatedAt: 1000
    });
    const next = upsertWatchHistory({
      mediaId: 145064,
      tmdbId: 95479,
      aniListId: 145064,
      mediaType: 'ANIME',
      title: 'JUJUTSU KAISEN',
      posterUrl: '',
      backdropUrl: '',
      seasonNumber: 2,
      episodeNumber: 3,
      positionMs: 2000,
      durationMs: 100_000,
      updatedAt: 2000
    });
    expect(next.watchHistory).toHaveLength(1);
    expect(next.watchHistory[0]?.episodeNumber).toBe(3);
  });
});
