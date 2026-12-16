import { Router } from 'express';
import { srtToWebVtt, type SkipInterval, type SkipType } from '@metaserch/shared';
import { fetchResilientJson } from './resilientFetch.js';
import { parseSafeExternalUrl, readBoundedText, safeExternalFetch, verifyProxyParams } from './ssrfGuard.js';

const MAX_SUBTITLE_BYTES = 2 * 1024 * 1024; // 2 MB limit

export function createSubtitlesRouter(): Router {
  const router = Router();

  router.get('/vtt', async (req, res) => {
    const rawUrl = String(req.query.url ?? '').trim();
    const ref = req.query.ref ? String(req.query.ref).trim() : '';
    const exp = req.query.exp ? String(req.query.exp).trim() : undefined;
    const sig = req.query.sig ? String(req.query.sig).trim() : '';

    if (!rawUrl || !verifyProxyParams({ scope: 'subtitles', url: rawUrl, ref, ...(exp !== undefined ? { exp } : {}) }, sig)) {
      res.status(403).json({ error: 'Invalid or missing subtitle proxy signature' });
      return;
    }

    try {
      parseSafeExternalUrl(rawUrl);
      if (ref) parseSafeExternalUrl(ref);
    } catch (err) {
      res.status(403).json({ error: (err as Error).message });
      return;
    }

    try {
      const headers: Record<string, string> = {
        'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
        accept: 'text/vtt,text/plain,application/x-subrip,*/*'
      };
      if (ref) {
        headers.referer = ref;
        headers.origin = new URL(ref).origin;
      }

      const { response } = await safeExternalFetch(rawUrl, { headers, timeoutMs: 10_000 });
      if (!response.ok) {
        res.status(response.status).end();
        return;
      }
      const rawText = await readBoundedText(response, MAX_SUBTITLE_BYTES);
      const vtt = srtToWebVtt(rawText);

      res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'");
      res.setHeader('Cache-Control', 'public, max-age=1800');
      res.send(vtt);
    } catch (err) {
      res.status(502).json({ error: (err as Error).message });
    }
  });

  return router;
}

interface AniSkipRawResponse {
  found?: boolean;
  results?: Array<{
    skipType?: string;
    interval?: { startTime?: number; endTime?: number };
  }>;
}

export function createAniSkipRouter(): Router {
  const router = Router();

  router.get('/:malId/:episode', async (req, res) => {
    const malId = Number(req.params.malId);
    const episode = Number(req.params.episode);
    if (!Number.isInteger(malId) || malId <= 0 || !Number.isInteger(episode) || episode <= 0) {
      res.json({ intervals: [] });
      return;
    }

    const url = `https://api.aniskip.com/v2/skip-times/${malId}/${episode}?types=op&types=ed&types=mixed-op&types=mixed-ed&types=recap&episodeLength=0`;
    try {
      const data = await fetchResilientJson<AniSkipRawResponse>(url, {
        headers: {
          'user-agent': 'MetaStream/3.0',
          accept: 'application/json'
        },
        cacheTtlMs: 30 * 60 * 1000
      });

      const validTypes = new Set<string>(['op', 'ed', 'mixed-op', 'mixed-ed', 'recap']);
      const intervals: SkipInterval[] = [];
      if (data?.found && Array.isArray(data.results)) {
        for (const item of data.results) {
          const skipType = (item.skipType ?? '').toLowerCase();
          const start = item.interval?.startTime ?? -1;
          const end = item.interval?.endTime ?? -1;
          if (!validTypes.has(skipType) || start < 0 || end <= start) continue;
          intervals.push({
            type: skipType as SkipType,
            startTimeSec: start,
            endTimeSec: end
          });
        }
      }
      res.json({ intervals });
    } catch {
      res.json({ intervals: [] });
    }
  });

  return router;
}
