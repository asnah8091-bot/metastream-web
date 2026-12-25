import express, { Router } from 'express';

const MAL_TOKEN_URL = 'https://myanimelist.net/v1/oauth2/token';
const MAL_API_BASE = 'https://api.myanimelist.net/v2';
const ALLOWED_MAL_STATUSES = new Set([
  'watching',
  'completed',
  'on_hold',
  'dropped',
  'plan_to_watch'
]);

export function resolveTrackerPublicConfig(env: NodeJS.ProcessEnv = process.env) {
  const anilistClientId = (env.ANILIST_CLIENT_ID ?? '').trim();
  const malClientId = (env.MAL_CLIENT_ID ?? '').trim();
  const anilistRedirectUri =
    (env.ANILIST_REDIRECT_URI ?? '').trim() || 'https://metastream-web.vercel.app/oauth/anilist';
  const malRedirectUri =
    (env.MAL_REDIRECT_URI ?? '').trim() || 'https://metastream-web.vercel.app/oauth/mal';
  return {
    anilistClientId,
    malClientId,
    anilistRedirectUri,
    malRedirectUri,
    malHasSecret: Boolean((env.MAL_CLIENT_SECRET ?? '').trim())
  };
}

function extractBearerHeader(authHeader: string | undefined): string | null {
  const clean = (authHeader ?? '').trim();
  if (!/^Bearer\s+[A-Za-z0-9._\-~+/=]{10,}$/i.test(clean)) return null;
  return clean;
}

export function createTrackerRouter(): Router {
  const router = Router();
  router.use(express.json({ limit: '16kb' }));

  router.get('/config', (_req, res) => {
    res.json(resolveTrackerPublicConfig());
  });

  router.post('/mal/token', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const grantType = body.grantType === 'refresh_token' ? 'refresh_token' : 'authorization_code';
    const clientId =
      (process.env.MAL_CLIENT_ID ?? '').trim() || String(body.clientId ?? '').trim();
    if (!clientId || !/^[A-Za-z0-9_-]{6,128}$/.test(clientId)) {
      res.status(400).json({ error: 'Missing or invalid MyAnimeList Client ID.' });
      return;
    }

    const params = new URLSearchParams();
    params.set('client_id', clientId);
    const clientSecret = (process.env.MAL_CLIENT_SECRET ?? '').trim();
    if (clientSecret) {
      params.set('client_secret', clientSecret);
    }
    params.set('grant_type', grantType);

    if (grantType === 'authorization_code') {
      const code = String(body.code ?? '').trim();
      const verifier = String(body.codeVerifier ?? '').trim();
      const redirectUri =
        String(body.redirectUri ?? '').trim() ||
        resolveTrackerPublicConfig().malRedirectUri;
      if (!code || !verifier) {
        res.status(400).json({ error: 'Authorization code and PKCE verifier are required.' });
        return;
      }
      params.set('code', code);
      params.set('code_verifier', verifier);
      if (redirectUri) params.set('redirect_uri', redirectUri);
    } else {
      const refreshToken = String(body.refreshToken ?? '').trim();
      if (!refreshToken) {
        res.status(400).json({ error: 'Refresh token is required.' });
        return;
      }
      params.set('refresh_token', refreshToken);
    }

    try {
      const upstream = await fetch(MAL_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params.toString(),
        signal: AbortSignal.timeout(15_000)
      });
      const text = await upstream.text();
      res.status(upstream.status).type('application/json').send(text || '{}');
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'MAL token request failed' });
    }
  });

  router.get('/mal/me', async (req, res) => {
    const auth = extractBearerHeader(req.headers.authorization);
    if (!auth) {
      res.status(401).json({ error: 'Missing Bearer token' });
      return;
    }
    try {
      const upstream = await fetch(`${MAL_API_BASE}/users/@me?fields=id,name,picture`, {
        headers: { Authorization: auth },
        signal: AbortSignal.timeout(12_000)
      });
      const text = await upstream.text();
      res.status(upstream.status).type('application/json').send(text || '{}');
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'MAL profile fetch failed' });
    }
  });

  router.get('/mal/list', async (req, res) => {
    const auth = extractBearerHeader(req.headers.authorization);
    if (!auth) {
      res.status(401).json({ error: 'Missing Bearer token' });
      return;
    }
    const offset = Math.max(0, Math.min(2000, Number.parseInt(String(req.query.offset ?? '0'), 10) || 0));
    const limit = Math.max(1, Math.min(100, Number.parseInt(String(req.query.limit ?? '100'), 10) || 100));
    const statusRaw = String(req.query.status ?? '').trim().toLowerCase();
    const qs = new URLSearchParams({
      fields: 'list_status,num_episodes,mean,synopsis,main_picture,genres,start_date',
      limit: String(limit),
      offset: String(offset),
      nsfw: 'true'
    });
    if (ALLOWED_MAL_STATUSES.has(statusRaw)) {
      qs.set('status', statusRaw);
    }
    try {
      const upstream = await fetch(`${MAL_API_BASE}/users/@me/animelist?${qs.toString()}`, {
        headers: { Authorization: auth },
        signal: AbortSignal.timeout(15_000)
      });
      const text = await upstream.text();
      res.status(upstream.status).type('application/json').send(text || '{}');
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'MAL animelist fetch failed' });
    }
  });

  router.put('/mal/anime/:malId/status', async (req, res) => {
    const auth = extractBearerHeader(req.headers.authorization);
    if (!auth) {
      res.status(401).json({ error: 'Missing Bearer token' });
      return;
    }
    const malId = String(req.params.malId ?? '').trim();
    if (!/^\d{1,8}$/.test(malId)) {
      res.status(400).json({ error: 'Invalid MAL anime ID' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const params = new URLSearchParams();
    if (typeof body.status === 'string' && ALLOWED_MAL_STATUSES.has(body.status.trim().toLowerCase())) {
      params.set('status', body.status.trim().toLowerCase());
    }
    if (typeof body.numWatchedEpisodes === 'number' && Number.isFinite(body.numWatchedEpisodes)) {
      params.set('num_watched_episodes', String(Math.max(0, Math.floor(body.numWatchedEpisodes))));
    }
    if (typeof body.score === 'number' && Number.isFinite(body.score)) {
      params.set('score', String(Math.max(0, Math.min(10, Math.floor(body.score)))));
    }
    if (!params.toString()) {
      res.status(400).json({ error: 'At least one list status field is required.' });
      return;
    }
    try {
      const upstream = await fetch(`${MAL_API_BASE}/anime/${malId}/my_list_status`, {
        method: 'PUT',
        headers: {
          Authorization: auth,
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: params.toString(),
        signal: AbortSignal.timeout(12_000)
      });
      const text = await upstream.text();
      res.status(upstream.status).type('application/json').send(text || '{}');
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'MAL list update failed' });
    }
  });

  return router;
}
