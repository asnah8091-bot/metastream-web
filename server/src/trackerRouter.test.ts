import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './index.js';
import { resolveTrackerPublicConfig } from './trackerRouter.js';

describe('tracker OAuth config and MAL guardrails', () => {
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

  it('exposes /api/tracker/config with redirect defaults and never leaks secret', async () => {
    const res = await fetch(`${baseUrl}/api/tracker/config`);
    expect(res.status).toBe(200);
    const body = await res.json() as { anilistRedirectUri: string; malRedirectUri: string };
    expect(body.anilistRedirectUri).toContain('/oauth/anilist');
    expect(body.malRedirectUri).toContain('/oauth/mal');
    expect(Object.prototype.hasOwnProperty.call(body, 'malClientSecret')).toBe(false);

    const resolved = resolveTrackerPublicConfig({
      ANILIST_CLIENT_ID: '12345',
      MAL_CLIENT_ID: 'mal_abc',
      MAL_CLIENT_SECRET: 'super_secret_should_not_appear'
    });
    expect(resolved.anilistClientId).toBe('12345');
    expect(resolved.malClientId).toBe('mal_abc');
    expect(resolved.malHasSecret).toBe(true);
    expect(JSON.stringify(resolved)).not.toContain('super_secret_should_not_appear');
  });

  it('rejects malformed MAL IDs and missing auth tokens cleanly', async () => {
    const noAuth = await fetch(`${baseUrl}/api/tracker/mal/me`);
    expect(noAuth.status).toBe(401);

    const badId = await fetch(`${baseUrl}/api/tracker/mal/anime/not-a-number/status`, {
      method: 'PUT',
      headers: {
        Authorization: 'Bearer valid_looking_dummy_token_123456',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ status: 'watching', numWatchedEpisodes: 2 })
    });
    expect(badId.status).toBe(400);

    const missingClientId = await fetch(`${baseUrl}/api/tracker/mal/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ grantType: 'authorization_code', code: 'abc', codeVerifier: '123' })
    });
    expect(missingClientId.status).toBe(400);
  });
});
