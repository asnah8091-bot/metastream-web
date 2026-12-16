// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { MediaItem } from '@metaserch/shared';
import { hasEmoji } from '@metaserch/shared';
import {
  buildBrowseQueryParams,
  computeFuzzyRelevanceScore,
  rankSearchMediaResults
} from './searchHelpers';

const SAMPLE_ITEMS: MediaItem[] = [
  {
    id: 1,
    tmdbId: 1,
    title: 'Inception',
    overview: 'Dream heist thriller',
    posterUrl: 'https://image.tmdb.org/t/p/w500/a.jpg',
    backdropUrl: 'https://image.tmdb.org/t/p/w1280/a.jpg',
    releaseDate: '2010-07-16',
    voteAverage: 8.8,
    voteCount: 35000,
    mediaType: 'MOVIE',
    genres: ['Sci-Fi', 'Action'],
    popularity: 120
  },
  {
    id: 2,
    tmdbId: 2,
    title: 'Incredibles 2',
    overview: 'Superhero family',
    posterUrl: 'https://image.tmdb.org/t/p/w500/b.jpg',
    backdropUrl: 'https://image.tmdb.org/t/p/w1280/b.jpg',
    releaseDate: '2018-06-15',
    voteAverage: 7.5,
    voteCount: 12000,
    mediaType: 'MOVIE',
    genres: ['Animation', 'Action'],
    popularity: 60
  },
  {
    id: 3,
    tmdbId: 3,
    title: 'Attack on Titan',
    overview: 'Titans wall survival',
    posterUrl: 'https://image.tmdb.org/t/p/w500/c.jpg',
    backdropUrl: 'https://image.tmdb.org/t/p/w1280/c.jpg',
    releaseDate: '2013-04-07',
    voteAverage: 8.9,
    voteCount: 18000,
    mediaType: 'ANIME',
    genres: ['Action', 'Drama'],
    popularity: 110
  }
];

describe('discovery, browse params, and fuzzy search helpers', () => {
  it('ranks exact and typo-tolerant query matches accurately', () => {
    expect(computeFuzzyRelevanceScore('Inception', 'inception')).toBeGreaterThan(
      computeFuzzyRelevanceScore('Incredibles 2', 'inception')
    );
    const ranked = rankSearchMediaResults(SAMPLE_ITEMS, 'incption', 'ALL');
    expect(ranked[0]?.title).toBe('Inception');
    expect(ranked.every((item) => !hasEmoji(item.title))).toBe(true);
  });

  it('filters search results cleanly by category tab', () => {
    const animeOnly = rankSearchMediaResults(SAMPLE_ITEMS, 'titan', 'ANIME');
    expect(animeOnly).toHaveLength(1);
    expect(animeOnly[0]?.mediaType).toBe('ANIME');
  });

  it('builds consistent browse URLSearchParams matching Android filters', () => {
    const qs = buildBrowseQueryParams({
      type: 'MOVIES',
      sort: 'TOP_RATED',
      genreId: '28',
      year: 2024,
      platform: 'NETFLIX',
      language: 'HINDI',
      region: 'IN'
    });
    expect(qs.get('type')).toBe('MOVIES');
    expect(qs.get('sort')).toBe('TOP_RATED');
    expect(qs.get('genreId')).toBe('28');
    expect(qs.get('year')).toBe('2024');
    expect(qs.get('platform')).toBe('NETFLIX');
    expect(qs.get('language')).toBe('HINDI');
    expect(qs.get('region')).toBe('IN');
  });
});
