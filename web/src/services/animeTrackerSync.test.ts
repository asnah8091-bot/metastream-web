// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  buildAniListAuthorizeUrl,
  buildMalAuthorizeUrl,
  generatePkceVerifier,
  normalizeAniListCollection,
  normalizeMalListItems,
  parseAniListFragmentToken
} from './animeTrackerSync';
import { buildRecommendedNames, resolveSanitizedAvatarId } from './cloudSyncMerge';

describe('AniList and MyAnimeList OAuth & Two-Way Sync', () => {
  it('builds AniList implicit grant and MyAnimeList PKCE authorize URLs cleanly', () => {
    const alUrl = buildAniListAuthorizeUrl('98765', 'https://metastream-web.vercel.app');
    expect(alUrl).toContain('https://anilist.co/api/v2/oauth/authorize');
    expect(alUrl).toContain('client_id=98765');
    expect(alUrl).toContain('response_type=token');

    const verifier = generatePkceVerifier(64);
    expect(verifier.length).toBe(64);

    const malUrl = buildMalAuthorizeUrl({
      clientId: 'mal_client_123',
      redirectUri: 'https://metastream-web.vercel.app/oauth/mal',
      codeChallenge: verifier,
      state: 'web:https://metastream-web.vercel.app|abc'
    });
    expect(malUrl).toContain('https://myanimelist.net/v1/oauth2/authorize');
    expect(malUrl).toContain('code_challenge_method=plain');
    expect(malUrl).toContain(`code_challenge=${verifier}`);
  });

  it('parses AniList hash fragment token and expiry', () => {
    const parsed = parseAniListFragmentToken(
      '#access_token=jwt.token.value&token_type=Bearer&expires_in=31536000&state=android'
    );
    expect(parsed).toEqual({
      accessToken: 'jwt.token.value',
      expiresInSec: 31536000,
      state: 'android'
    });
  });

  it('normalizes AniList MediaListCollection into history, watchLater, and finished episode keys', () => {
    const out = normalizeAniListCollection([
      {
        status: 'CURRENT',
        entries: [
          {
            status: 'CURRENT',
            progress: 4,
            updatedAt: 1735000000,
            media: {
              id: 21,
              idMal: 21,
              title: { english: 'One Piece', romaji: 'One Piece' },
              coverImage: { extraLarge: 'https://s4.anilist.co/onepiece.jpg' },
              averageScore: 88,
              genres: ['Action', 'Adventure']
            }
          }
        ]
      },
      {
        status: 'PLANNING',
        entries: [
          {
            status: 'PLANNING',
            progress: 0,
            media: {
              id: 16498,
              idMal: 16498,
              title: { english: 'Attack on Titan' },
              coverImage: { large: 'https://s4.anilist.co/aot.jpg' }
            }
          }
        ]
      }
    ]);

    expect(out.history.length).toBe(1);
    expect(out.history[0]?.episodeNumber).toBe(5);
    expect(out.history[0]?.malId).toBe(21);
    expect(out.watchLater.length).toBe(1);
    expect(out.watchLater[0]?.aniListId).toBe(16498);
    expect(out.finishedKeys).toContain('finished_ep_anilist_21_s1_e4');
  });

  it('normalizes MyAnimeList anime list entries and supports tracker avatar IDs & recommended names', () => {
    const malOut = normalizeMalListItems([
      {
        node: {
          id: 52991,
          title: 'Frieren',
          main_picture: { large: 'https://cdn.myanimelist.net/frieren.jpg' },
          mean: 9.3,
          genres: [{ name: 'Fantasy' }]
        },
        list_status: {
          status: 'watching',
          num_episodes_watched: 12,
          updated_at: '2026-12-20T10:00:00Z'
        }
      },
      {
        node: {
          id: 11061,
          title: 'Hunter x Hunter'
        },
        list_status: {
          status: 'plan_to_watch',
          num_episodes_watched: 0
        }
      }
    ]);

    expect(malOut.history.length).toBe(1);
    expect(malOut.history[0]?.malId).toBe(52991);
    expect(malOut.history[0]?.episodeNumber).toBe(13);
    expect(malOut.watchLater.length).toBe(1);
    expect(malOut.finishedKeys).toContain('finished_ep_mal_52991_s1_e12');

    expect(resolveSanitizedAvatarId('anilist', false)).toBe('anilist');
    expect(resolveSanitizedAvatarId('mal', false)).toBe('mal');

    const names = buildRecommendedNames('Alex Mercer', 'alex@example.com', ['OtakuAL', 'MalFan']);
    expect(names.slice(0, 3)).toEqual(['OtakuAL', 'MalFan', 'Alex Mercer']);
  });
});
