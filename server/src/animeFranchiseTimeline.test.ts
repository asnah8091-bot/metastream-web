import { describe, expect, it } from 'vitest';
import type { EpisodeItem, SeasonInfo } from '@metaserch/shared';
import {
  buildChronologicalTimeline,
  sliceTmdbEpisodesForEntry,
  type AniListFranchiseNode
} from './animeFranchiseTimeline.js';
import { matchSpecialMetaFromParent, mergeAniZipEpisodes, parseAniZipEpisodeBundle, parseAniZipEpisodesJson } from './anilistRouter.js';

describe('anime chronological franchise timeline and merged TMDB slicing', () => {
  it('splits merged Jujutsu Kaisen TMDB Season 1 (59 eps) into chronological TV + Movie timeline', () => {
    const nodes: AniListFranchiseNode[] = [
      {
        id: 145064, malId: 51009, format: 'TV', episodes: 23, durationMinutes: 24, status: 'FINISHED',
        nextAiringEpisode: 0, title: 'JUJUTSU KAISEN Season 2', romajiTitle: '',
        airDate: '2023-07-06', sortYear: 2023, sortMonth: 7, sortDay: 6,
        posterUrl: '', backdropUrl: '', overview: '', sequelIds: [172463]
      },
      {
        id: 131573, malId: 48561, format: 'MOVIE', episodes: 1, durationMinutes: 105, status: 'FINISHED',
        nextAiringEpisode: 0, title: 'JUJUTSU KAISEN 0', romajiTitle: '',
        airDate: '2021-12-24', sortYear: 2021, sortMonth: 12, sortDay: 24,
        posterUrl: '', backdropUrl: '', overview: '', sequelIds: []
      },
      {
        id: 172463, malId: 57658, format: 'TV', episodes: 12, durationMinutes: 24, status: 'FINISHED',
        nextAiringEpisode: 0, title: 'JUJUTSU KAISEN Season 3', romajiTitle: '',
        airDate: '2026-01-09', sortYear: 2026, sortMonth: 1, sortDay: 9,
        posterUrl: '', backdropUrl: '', overview: '', sequelIds: []
      },
      {
        id: 113415, malId: 40748, format: 'TV', episodes: 24, durationMinutes: 24, status: 'FINISHED',
        nextAiringEpisode: 0, title: 'JUJUTSU KAISEN', romajiTitle: '',
        airDate: '2020-10-03', sortYear: 2020, sortMonth: 10, sortDay: 3,
        posterUrl: '', backdropUrl: '', overview: '', sequelIds: [145064]
      }
    ];
    const tmdbMerged: SeasonInfo[] = [
      { id: 1, seasonNumber: 1, name: 'Season 1', episodeCount: 59, airDate: '2020-10-03', posterUrl: '' }
    ];

    const timeline = buildChronologicalTimeline(nodes, tmdbMerged, 'JUJUTSU KAISEN', '2026-12-13');
    expect(timeline).toHaveLength(4);
    expect(timeline[0]?.pillLabel).toBe('Season 1 (24 Ep)');
    expect(timeline[0]?.malId).toBe(40748);
    expect(timeline[1]?.pillLabel).toBe('Movie: JUJUTSU KAISEN 0 (2021)');
    expect(timeline[1]?.entryFormat).toBe('MOVIE');
    expect(timeline[1]?.malId).toBe(48561);
    expect(timeline[2]?.pillLabel).toBe('Season 2 (23 Ep)');
    expect(timeline[2]?.tvSeasonNumber).toBe(2);
    expect(timeline[2]?.tmdbEpisodeStart).toBe(25);
    expect(timeline[2]?.malId).toBe(51009);
    expect(timeline[3]?.pillLabel).toBe('Season 3 (12 Ep)');

    const tmdbEps: EpisodeItem[] = Array.from({ length: 59 }, (_, i) => {
      const idx = i + 1;
      const airDate = idx <= 24 ? '2020-10-03' : idx <= 47 ? '2023-07-06' : '2026-01-09';
      return {
        id: idx,
        seasonNumber: 1,
        episodeNumber: idx,
        name: idx === 25 ? 'Hidden Inventory' : `Ep ${idx}`,
        overview: '',
        stillUrl: '',
        airDate,
        runtime: 24
      };
    });

    const s2Eps = sliceTmdbEpisodesForEntry({
      allRegularTmdbEpisodes: tmdbEps,
      specialTmdbEpisodes: [],
      entry: timeline[2]!,
      nextTvAirDate: '2026-01-09',
      fallbackBackdrop: '',
      todayIso: '2026-12-13'
    });
    expect(s2Eps).toHaveLength(23);
    expect(s2Eps[0]?.episodeNumber).toBe(1);
    expect(s2Eps[0]?.name).toBe('Hidden Inventory');
    expect(s2Eps[22]?.episodeNumber).toBe(23);
  });

  it('interleaves OVAs cleanly and preserves One Piece multi-season TMDB arcs', () => {
    const aotNodes: AniListFranchiseNode[] = [
      {
        id: 16498, malId: 16498, format: 'TV', episodes: 25, durationMinutes: 24, status: 'FINISHED',
        nextAiringEpisode: 0, title: 'Attack on Titan', romajiTitle: '',
        airDate: '2013-04-07', sortYear: 2013, sortMonth: 4, sortDay: 7,
        posterUrl: '', backdropUrl: '', overview: '', sequelIds: [20958]
      },
      {
        id: 18397, malId: 18397, format: 'OVA', episodes: 3, durationMinutes: 24, status: 'FINISHED',
        nextAiringEpisode: 0, title: 'Attack on Titan OVA', romajiTitle: '',
        airDate: '2013-12-09', sortYear: 2013, sortMonth: 12, sortDay: 9,
        posterUrl: '', backdropUrl: '', overview: '', sequelIds: []
      },
      {
        id: 20958, malId: 25777, format: 'TV', episodes: 12, durationMinutes: 24, status: 'FINISHED',
        nextAiringEpisode: 0, title: 'Attack on Titan Season 2', romajiTitle: '',
        airDate: '2017-04-01', sortYear: 2017, sortMonth: 4, sortDay: 1,
        posterUrl: '', backdropUrl: '', overview: '', sequelIds: []
      },
      {
        id: 99999, malId: 99999, format: 'SPECIAL', episodes: 2, durationMinutes: 2, status: 'FINISHED',
        nextAiringEpisode: 0, title: 'Short Promo', romajiTitle: '',
        airDate: '2013-03-01', sortYear: 2013, sortMonth: 3, sortDay: 1,
        posterUrl: '', backdropUrl: '', overview: '', sequelIds: []
      }
    ];
    const aot = buildChronologicalTimeline(aotNodes, [], 'Attack on Titan', '2026-12-13');
    expect(aot).toHaveLength(3);
    expect(aot[1]?.entryFormat).toBe('OVA');
    expect(aot[2]?.shortLabel).toBe('Season 2');

    const opNodes: AniListFranchiseNode[] = [
      {
        id: 21, malId: 21, format: 'TV', episodes: 1122, durationMinutes: 24, status: 'RELEASING',
        nextAiringEpisode: 1123, title: 'One Piece', romajiTitle: '',
        airDate: '1999-10-20', sortYear: 1999, sortMonth: 10, sortDay: 20,
        posterUrl: '', backdropUrl: '', overview: '', sequelIds: []
      },
      {
        id: 141902, malId: 50410, format: 'MOVIE', episodes: 1, durationMinutes: 115, status: 'FINISHED',
        nextAiringEpisode: 0, title: 'One Piece Film: Red', romajiTitle: '',
        airDate: '2022-08-06', sortYear: 2022, sortMonth: 8, sortDay: 6,
        posterUrl: '', backdropUrl: '', overview: '', sequelIds: []
      }
    ];
    const tmdbOp: SeasonInfo[] = [
      { id: 1, seasonNumber: 1, name: 'East Blue', episodeCount: 61, airDate: '1999-10-20', posterUrl: '' },
      { id: 21, seasonNumber: 21, name: 'Wano Country', episodeCount: 197, airDate: '2019-07-07', posterUrl: '' },
      { id: 22, seasonNumber: 22, name: 'Egghead Island', episodeCount: 67, airDate: '2024-01-07', posterUrl: '' }
    ];
    const op = buildChronologicalTimeline(opNodes, tmdbOp, 'One Piece', '2026-12-13');
    expect(op).toHaveLength(4);
    expect(op[1]?.shortLabel).toBe('Season 21');
    expect(op[2]?.entryFormat).toBe('MOVIE');
    expect(op[3]?.shortLabel).toBe('Season 22');
  });

  it('enriches anime episode metadata and thumbnails from api.ani.zip mappings only', () => {
    const parsed = parseAniZipEpisodesJson({
      episodes: {
        '1': {
          title: { en: 'Tell Me, Teacher', ja: 'Oshiete' },
          summary: 'Kei discovers something unusual.\nSource: AniDB',
          image: 'https://artworks.thetvdb.com/banners/episodes/79062/301625.jpg',
          airdate: '2002-01-10',
          length: 24
        },
        S1: {
          title: { en: 'Special Extra' },
          image: 'https://artworks.thetvdb.com/banners/episodes/79062/special.jpg'
        }
      },
      images: [{ coverType: 'Poster', url: 'https://ignored.example.com/poster.jpg' }]
    });
    expect(parsed.size).toBe(1);
    const merged = mergeAniZipEpisodes(
      [
        { id: 1, seasonNumber: 1, episodeNumber: 1, name: 'Episode 1', overview: 'Fallback', stillUrl: 'https://fallback.jpg', airDate: '', runtime: 0 },
        { id: 2, seasonNumber: 1, episodeNumber: 2, name: 'Episode 2', overview: 'Keep', stillUrl: 'https://keep2.jpg', airDate: '', runtime: 23 }
      ],
      parsed
    );
    expect(merged[0]?.name).toBe('Tell Me, Teacher');
    expect(merged[0]?.overview).toBe('Kei discovers something unusual.');
    expect(merged[0]?.stillUrl).toBe('https://artworks.thetvdb.com/banners/episodes/79062/301625.jpg');
    expect(merged[0]?.airDate).toBe('2002-01-10');
    expect(merged[0]?.runtime).toBe(24);
    expect(merged[1]?.name).toBe('Episode 2');
    expect(merged[1]?.stillUrl).toBe('https://keep2.jpg');

    const parentBundle = parseAniZipEpisodeBundle({
      episodes: { S1: { title: { en: 'Secret Couple' }, airdate: '2002-10-25' } }
    });
    const matched = matchSpecialMetaFromParent(parentBundle.specials, 'OVA: Secret Couple', '2002-10-25');
    expect(matched?.title).toBe('Secret Couple');
    expect(matched?.airDate).toBe('2002-10-25');
  });

  it('avoids doubled OVA suffix in shortLabel and pillLabel', () => {
    const timeline = buildChronologicalTimeline(
      [
        {
          id: 203368,
          format: 'OVA',
          episodes: 1,
          durationMinutes: 29,
          status: 'FINISHED',
          title: 'Onegai Teacher OVA',
          romajiTitle: 'Onegai Teacher OVA',
          airDate: '2026-11-12',
          sortYear: 2026,
          sortMonth: 11,
          sortDay: 12,
          posterUrl: '',
          backdropUrl: '',
          overview: '',
          sequelIds: []
        }
      ],
      [],
      'Please Teacher!',
      '2026-12-27'
    );
    expect(timeline[0]?.shortLabel).toBe('OVA: Onegai Teacher');
    expect(timeline[0]?.pillLabel).toBe('OVA: Onegai Teacher (2026)');
  });
});
