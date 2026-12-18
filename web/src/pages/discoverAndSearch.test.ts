// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { MOVIE_GENRES, type MediaItem } from '@metaserch/shared';
import { hasEmoji } from '@metaserch/shared';
import { CategoryBrowsePage } from './CategoryBrowsePage';
import { HeroCarousel } from '../components/HeroCarousel';
import { ProgressiveBlur, buildProgressiveBlurLayers } from '../components/ProgressiveBlur';
import { apiClient } from '../services/apiClient';
import {
  BROWSE_YEAR_OPTIONS,
  availableUnifiedGenresFor,
  buildBrowseQueryParams,
  computeFuzzyRelevanceScore,
  formatBrowseFilterLabels,
  getMediaItemUniqueKey,
  mergeUniqueMediaPage,
  rankSearchMediaResults,
  shouldTriggerScrollLoadMore,
  toggleCategorySelection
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

  it('handles multi-select genre, year, and category filter helpers cleanly', () => {
    const narrowed = toggleCategorySelection(['MOVIES', 'SHOWS', 'ANIME'], 'MOVIES');
    expect(narrowed).toEqual(['MOVIES']);
    const combined = toggleCategorySelection(narrowed, 'ANIME');
    expect(combined).toEqual(['MOVIES', 'ANIME']);
    const resetToAll = toggleCategorySelection(combined, 'SHOWS');
    expect(resetToAll).toEqual(['MOVIES', 'SHOWS', 'ANIME']);

    const animeOnlyGenres = availableUnifiedGenresFor(['ANIME']);
    expect(animeOnlyGenres.some((g) => g.id === 'anime_mecha')).toBe(true);
    expect(animeOnlyGenres.some((g) => g.id === 'western')).toBe(false);

    const labels = formatBrowseFilterLabels(MOVIE_GENRES, ['28', '12'], [2024, 2026]);
    expect(labels.hasGenre).toBe(true);
    expect(labels.hasYear).toBe(true);
    expect(labels.genreLabel).toBe('Action +1');
    expect(labels.yearLabel).toBe('2026 +1');
    expect(labels.unifiedLabel).toBe('Action +1 • 2026 +1');

    const multiQs = buildBrowseQueryParams({
      type: 'MOVIES',
      genreIds: ['28', '12'],
      years: [2026, 2024]
    });
    expect(multiQs.get('genreId')).toBe('28,12');
    expect(multiQs.get('years')).toBe('2026,2024');
    expect(BROWSE_YEAR_OPTIONS[0]).toBe(new Date().getFullYear());
    expect(BROWSE_YEAR_OPTIONS[BROWSE_YEAR_OPTIONS.length - 1]).toBe(1970);
    expect(BROWSE_YEAR_OPTIONS[0]).toBeGreaterThan(BROWSE_YEAR_OPTIONS[1]!);
  });

  it('deduplicates paginated items across Movies, Shows, and Anime pages cleanly', () => {
    const page1 = [
      SAMPLE_ITEMS[0]!,
      { ...SAMPLE_ITEMS[2]!, tmdbId: 0, aniListId: 9910, id: 9910 }
    ];
    const firstMerge = mergeUniqueMediaPage([], page1, 1);
    expect(firstMerge.items).toHaveLength(2);
    expect(firstMerge.addedCount).toBe(2);
    expect(firstMerge.hasMore).toBe(true);
    expect(getMediaItemUniqueKey(page1[1]!)).toBe('ANIME-9910');

    // Page 2 repeats Anime #9910 and introduces Show #22
    const page2 = [
      { ...SAMPLE_ITEMS[2]!, tmdbId: 0, aniListId: 9910, id: 9910 },
      { ...SAMPLE_ITEMS[1]!, id: 22, tmdbId: 22, mediaType: 'TV' as const, title: 'Dark' }
    ];
    const secondMerge = mergeUniqueMediaPage(firstMerge.items, page2, 2);
    expect(secondMerge.items).toHaveLength(3);
    expect(secondMerge.addedCount).toBe(1);
    expect(secondMerge.hasMore).toBe(true);

    // Empty page or zero new additions stops infinite scroll cleanly
    const exhaustedMerge = mergeUniqueMediaPage(secondMerge.items, [], 3);
    expect(exhaustedMerge.items).toHaveLength(3);
    expect(exhaustedMerge.hasMore).toBe(false);
  });

  it('evaluates scroll-to-load threshold within Android-matched lookahead margin', () => {
    expect(
      shouldTriggerScrollLoadMore({
        itemCount: 20,
        isLoadingInitial: false,
        isLoadingMore: false,
        hasMore: true,
        hasLoadMoreError: false,
        sentinelTopPx: 1400,
        viewportHeightPx: 900,
        preloadMarginPx: 640
      })
    ).toBe(true);

    expect(
      shouldTriggerScrollLoadMore({
        itemCount: 20,
        isLoadingInitial: false,
        isLoadingMore: false,
        hasMore: true,
        hasLoadMoreError: false,
        sentinelTopPx: 2200,
        viewportHeightPx: 900,
        preloadMarginPx: 640
      })
    ).toBe(false);

    expect(
      shouldTriggerScrollLoadMore({
        itemCount: 20,
        isLoadingInitial: false,
        isLoadingMore: true,
        hasMore: true,
        hasLoadMoreError: false,
        sentinelTopPx: 500,
        viewportHeightPx: 900
      })
    ).toBe(false);
  });

  it('replaces showcase banner cleanly without stacking when switching Movies, Shows, and Anime', async () => {
    window.scrollTo = vi.fn();
    const catSpy = vi.spyOn(apiClient, 'getCategory').mockImplementation(async (params) => {
      const mType = params.type === 'SHOWS' ? 'TV' : params.type === 'ANIME' ? 'ANIME' : 'MOVIE';
      return {
        page: params.page ?? 1,
        items: [{ ...SAMPLE_ITEMS[0]!, id: mType === 'TV' ? 202 : mType === 'ANIME' ? 303 : 101, tmdbId: mType === 'TV' ? 202 : mType === 'ANIME' ? 303 : 101, mediaType: mType, title: `${mType} Title` }]
      };
    });

    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);

    try {
      await act(async () => {
        root.render(
          createElement(
            MemoryRouter,
            { initialEntries: ['/browse?type=MOVIES'] },
            createElement(CategoryBrowsePage)
          )
        );
      });
      await act(async () => {
        await Promise.resolve();
      });
      expect(host.querySelectorAll('.category-showcase-card')).toHaveLength(1);
      expect(host.querySelector('.category-showcase-title')?.textContent).toBe('All Movies');

      const showsTab = Array.from(host.querySelectorAll('.category-top-switcher button')).find((b) => b.textContent === 'Shows') as HTMLButtonElement | undefined;
      expect(showsTab).toBeDefined();
      await act(async () => {
        showsTab!.click();
      });
      await act(async () => {
        await Promise.resolve();
      });
      expect(host.querySelectorAll('.category-showcase-card')).toHaveLength(1);
      expect(host.querySelector('.category-showcase-title')?.textContent).toBe('All TV Shows');

      const animeTab = Array.from(host.querySelectorAll('.category-top-switcher button')).find((b) => b.textContent === 'Anime') as HTMLButtonElement | undefined;
      expect(animeTab).toBeDefined();
      await act(async () => {
        animeTab!.click();
      });
      await act(async () => {
        await Promise.resolve();
      });
      expect(host.querySelectorAll('.category-showcase-card')).toHaveLength(1);
      expect(host.querySelector('.category-showcase-title')?.textContent).toBe('All Anime');
    } finally {
      await act(async () => {
        root.unmount();
      });
      host.remove();
      catSpy.mockRestore();
    }
  });

  it('computes 7 staggered progressive blur layers ramping from 50% to maxSigma 25', () => {
    const specs = buildProgressiveBlurLayers(0.5, 25, 7);
    expect(specs).toHaveLength(7);
    expect(specs[0]?.startPercent).toBe(50);
    expect(specs[0]?.sigmaPx).toBeGreaterThan(0);
    expect(specs[6]?.fullPercent).toBe(100);
    expect(specs[6]?.sigmaPx).toBe(25);
    for (let i = 1; i < specs.length; i += 1) {
      expect(specs[i]!.sigmaPx).toBeGreaterThan(specs[i - 1]!.sigmaPx);
      expect(specs[i]!.startPercent).toBeGreaterThan(specs[i - 1]!.startPercent);
      expect(specs[i]!.fullPercent).toBeGreaterThan(specs[i - 1]!.fullPercent);
    }
  });

  it('supports hero banner swipe left/right and edge nav button cycling', async () => {
    const heroItems: MediaItem[] = [
      { ...SAMPLE_ITEMS[0]!, id: 101, tmdbId: 101, title: 'Slide Alpha' },
      { ...SAMPLE_ITEMS[1]!, id: 102, tmdbId: 102, title: 'Slide Beta' }
    ];
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    try {
      await act(async () => {
        root.render(
          createElement(MemoryRouter, null, createElement(HeroCarousel, { items: heroItems, loading: false }))
        );
      });
      expect(host.querySelector('h1')?.textContent).toBe('Slide Alpha');

      const nextBtn = host.querySelector<HTMLButtonElement>('.hero-nav-btn.right');
      expect(nextBtn).not.toBeNull();
      await act(async () => {
        nextBtn!.click();
      });
      expect(host.querySelector('h1')?.textContent).toBe('Slide Beta');

      const prevBtn = host.querySelector<HTMLButtonElement>('.hero-nav-btn.left');
      expect(prevBtn).not.toBeNull();
      await act(async () => {
        prevBtn!.click();
      });
      expect(host.querySelector('h1')?.textContent).toBe('Slide Alpha');

      const hero = host.querySelector<HTMLElement>('.hero-billboard')!;
      const PtrEvent = typeof PointerEvent !== 'undefined' ? PointerEvent : MouseEvent;
      await act(async () => {
        hero.dispatchEvent(new PtrEvent('pointerdown', { clientX: 300, clientY: 200, bubbles: true }));
        hero.dispatchEvent(new PtrEvent('pointermove', { clientX: 180, clientY: 205, bubbles: true }));
        hero.dispatchEvent(new PtrEvent('pointerup', { clientX: 180, clientY: 205, bubbles: true }));
      });
      expect(host.querySelector('h1')?.textContent).toBe('Slide Beta');

      // Keyboard Left wraps around cleanly in infinite carousel order
      await act(async () => {
        hero.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
      });
      expect(host.querySelector('h1')?.textContent).toBe('Slide Alpha');

      // Progress dots: 2 pills total, tapping 2nd dot jumps to Slide Beta
      const dots = host.querySelectorAll<HTMLButtonElement>('.hero-progress-dot');
      expect(dots).toHaveLength(2);
      expect(dots[0]?.classList.contains('is-active')).toBe(true);
      expect(dots[0]?.querySelector('.hero-progress-fill')).not.toBeNull();
      await act(async () => {
        dots[1]!.click();
      });
      expect(host.querySelector('h1')?.textContent).toBe('Slide Beta');
    } finally {
      await act(async () => {
        root.unmount();
      });
      host.remove();
    }
  });

  it('supports generic itemCount + itemBuilder mode on HeroCarousel with infinite wrap', async () => {
    const labels = ['Custom Slide 0', 'Custom Slide 1', 'Custom Slide 2'];
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    try {
      await act(async () => {
        root.render(
          createElement(HeroCarousel, {
            itemCount: labels.length,
            itemBuilder: (idx: number) => createElement('h2', { className: 'custom-slide-title' }, labels[idx])
          })
        );
      });
      expect(host.querySelector('.custom-slide-title')?.textContent).toBe('Custom Slide 0');
      const hero = host.querySelector<HTMLElement>('.hero-carousel-host')!;
      // Pressing ArrowLeft on index 0 wraps infinitely to last slide (index 2)
      await act(async () => {
        hero.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
      });
      expect(host.querySelector('.custom-slide-title')?.textContent).toBe('Custom Slide 2');
      // Pressing ArrowRight on last slide wraps infinitely to index 0
      await act(async () => {
        hero.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      });
      expect(host.querySelector('.custom-slide-title')?.textContent).toBe('Custom Slide 0');
    } finally {
      await act(async () => {
        root.unmount();
      });
      host.remove();
    }
  });
});
