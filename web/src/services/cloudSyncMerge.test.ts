// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { PROFILE_AVATARS } from '@metaserch/shared';
import { resetStoreForTest, loadStoreState } from '../state/store';
import {
  buildRecommendedNames,
  clampJsonArray,
  mergeCloudAndLocalStore,
  watchedMapFromHistory
} from './cloudSyncMerge';

describe('Cloud Sync & Illustrated Avatars', () => {
  it('defines 12 illustrated avatar imageUrls across anime, movie, and tv categories', () => {
    expect(PROFILE_AVATARS.length).toBe(12);
    expect(PROFILE_AVATARS.every((a) => a.imageUrl === `/avatars/${a.id}.jpg`)).toBe(true);
    const categories = new Set(PROFILE_AVATARS.map((a) => a.category));
    expect(categories).toEqual(new Set(['ANIME', 'MOVIE', 'TV']));
  });

  it('prepends Google name and email handle to recommended names without duplicates', () => {
    const names = buildRecommendedNames('Alex Mercer', 'alex@example.com');
    expect(names[0]).toBe('Alex Mercer');
    expect(names[1]).toBe('alex');
    expect(names).toContain('MetaStream Viewer');
    const deduped = buildRecommendedNames('Cinema Fan', 'cinema@example.com');
    expect(deduped.filter((n) => n === 'Cinema Fan').length).toBe(1);
  });

  it('adopts Google recommended name/photo on first sign-in and merges history + reminders', () => {
    localStorage.clear();
    resetStoreForTest();
    const local = loadStoreState();
    local.watchHistory = [
      {
        mediaId: 101,
        tmdbId: 101,
        mediaType: 'MOVIE',
        title: 'Local Movie',
        posterUrl: 'https://image.tmdb.org/t/p/w500/a.jpg',
        backdropUrl: '',
        seasonNumber: 1,
        episodeNumber: 1,
        positionMs: 42000,
        durationMs: 120000,
        updatedAt: 2000
      }
    ];

    const { mergedState, mergedWatchedMap } = mergeCloudAndLocalStore({
      local,
      localWatchedMap: {},
      remoteDoc: {
        watchHistoryJson: JSON.stringify([
          {
            mediaId: 202,
            tmdbId: 202,
            mediaType: 'TV',
            title: 'Remote Series',
            posterUrl: 'https://image.tmdb.org/t/p/w500/b.jpg',
            backdropUrl: '',
            seasonNumber: 2,
            episodeNumber: 4,
            positionMs: 95000,
            durationMs: 100000,
            updatedAt: 3000
          }
        ]),
        remindersJson: JSON.stringify([
          {
            id: '202_series',
            tmdbId: 202,
            showTitle: 'Remote Series',
            airDate: '2026-12-30',
            season: 2,
            episode: 5,
            episodeName: 'Finale',
            posterUrl: '',
            createdAt: 1000
          }
        ])
      },
      authName: 'Asnah Ali',
      authPhotoUrl: 'https://lh3.googleusercontent.com/a/photo.jpg',
      isFirstSignIn: true
    });

    expect(mergedState.displayName).toBe('Asnah Ali');
    expect(mergedState.preferences.profileAvatarId).toBe('google');
    expect(mergedState.watchHistory.map((h) => h.tmdbId)).toEqual([202, 101]);
    expect(mergedState.reminders.length).toBe(1);
    expect(mergedWatchedMap['finished_ep_202_s2_e4']).toBe(true);
    expect(mergedWatchedMap['playback_pos_101_s1_e1']).toBe(42000);
  });

  it('respects user-customized name and illustrated avatar over Google defaults', () => {
    localStorage.clear();
    resetStoreForTest();
    const local = loadStoreState();
    local.displayName = 'Kitsune Fan';
    local.preferences.profileAvatarId = 'anime_kitsune';

    const { mergedState } = mergeCloudAndLocalStore({
      local,
      localWatchedMap: {},
      remoteDoc: null,
      authName: 'Asnah Ali',
      authPhotoUrl: 'https://lh3.googleusercontent.com/a/photo.jpg',
      isFirstSignIn: true
    });

    expect(mergedState.displayName).toBe('Kitsune Fan');
    expect(mergedState.preferences.profileAvatarId).toBe('anime_kitsune');
  });

  it('clamps oversized JSON arrays cleanly under Firestore rule byte limits', () => {
    const items = Array.from({ length: 100 }, (_, i) => ({
      id: i,
      payload: 'x'.repeat(300)
    }));
    const clamped = clampJsonArray(items, 5000);
    expect(clamped.length).toBeLessThanOrEqual(5000);
    expect(() => JSON.parse(clamped)).not.toThrow();

    const baseMap = watchedMapFromHistory({}, []);
    expect(baseMap).toEqual({});
  });
});
