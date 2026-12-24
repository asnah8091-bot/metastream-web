import { Router } from 'express';
import { srtToWebVtt, type SkipInterval, type SkipType, type SubtitleTrack } from '@metaserch/shared';
import { fetchResilientJson } from './resilientFetch.js';
import { parseSafeExternalUrl, readBoundedText, safeExternalFetch, signProxyParams, verifyProxyParams } from './ssrfGuard.js';
import { tmdbGet } from './tmdbRouter.js';

const MAX_SUBTITLE_BYTES = 2 * 1024 * 1024; // 2 MB limit
const OPENSUBS_V3_BASE = 'https://opensubtitles-v3.strem.io/subtitles';
const PRIORITY_SUB_LANGS: Record<string, number> = {
  en: 0, eng: 0,
  es: 1, spa: 1,
  hi: 2, hin: 2,
  fr: 3, fra: 3, fre: 3,
  de: 4, deu: 4, ger: 4,
  pt: 5, por: 5, pob: 5,
  ar: 6, ara: 6,
  ja: 7, jpn: 7,
  ko: 8, kor: 8,
  it: 9, ita: 9,
  ru: 10, rus: 10
};

const SUB_LANG_LABELS: Record<string, string> = {
  en: 'English', es: 'Spanish', hi: 'Hindi', fr: 'French', de: 'German',
  pt: 'Portuguese', ar: 'Arabic', ja: 'Japanese', ko: 'Korean', it: 'Italian',
  ru: 'Russian', zh: 'Chinese', tr: 'Turkish', ta: 'Tamil', te: 'Telugu',
  ml: 'Malayalam', bn: 'Bengali', id: 'Indonesian', vi: 'Vietnamese', th: 'Thai'
};

function normalizeSubLang(raw: string): string {
  const s = raw.trim().toLowerCase();
  const map: Record<string, string> = {
    eng: 'en', spa: 'es', hin: 'hi', fra: 'fr', fre: 'fr',
    deu: 'de', ger: 'de', por: 'pt', pob: 'pt', ara: 'ar',
    jpn: 'ja', kor: 'ko', ita: 'it', rus: 'ru', zho: 'zh',
    chi: 'zh', tur: 'tr', tam: 'ta', tel: 'te', mal: 'ml', ben: 'bn'
  };
  return map[s] ?? s.slice(0, 3);
}

interface OpenSubRawItem {
  id?: string;
  url?: string;
  lang?: string;
  subtitleFileName?: string;
  movieReleaseName?: string;
}

export function buildSignedSubtitleVttUrl(rawUrl: string, ref: string = ''): string {
  const exp = String(Date.now() + 2 * 60 * 60 * 1000);
  const sig = signProxyParams({ scope: 'subtitles', url: rawUrl, ref, exp });
  const qs = new URLSearchParams({ url: rawUrl, exp, sig });
  if (ref) qs.set('ref', ref);
  return `/api/subtitles/vtt?${qs.toString()}`;
}

export function parseOpenSubtitlesV3Tracks(
  subtitles: OpenSubRawItem[] | undefined,
  langFilter: string = ''
): SubtitleTrack[] {
  if (!Array.isArray(subtitles) || subtitles.length === 0) return [];
  const normFilter = langFilter ? normalizeSubLang(langFilter) : '';
  const all: Array<{ rank: number; langCode: string; langLabel: string; track: SubtitleTrack }> = [];

  for (let i = 0; i < subtitles.length; i++) {
    const item = subtitles[i];
    const rawUrl = String(item?.url ?? '').trim();
    if (!rawUrl.startsWith('http')) continue;
    try {
      parseSafeExternalUrl(rawUrl);
    } catch {
      continue;
    }
    const langCode = normalizeSubLang(String(item?.lang ?? 'eng'));
    if (normFilter && normFilter !== 'all' && langCode !== normFilter) continue;
    const langLabel = SUB_LANG_LABELS[langCode] ?? langCode.toUpperCase();
    const detail = String(item?.movieReleaseName || item?.subtitleFileName || item?.id || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 34);
    const label = detail ? `${langLabel} • ${detail} (Web)` : `${langLabel} (Web)`;
    all.push({
      rank: PRIORITY_SUB_LANGS[langCode] ?? 50,
      langCode,
      langLabel,
      track: {
        url: rawUrl,
        vttProxyUrl: buildSignedSubtitleVttUrl(rawUrl),
        language: langCode || 'und',
        label,
        mimeType: rawUrl.toLowerCase().includes('.vtt') ? 'text/vtt' : 'application/x-subrip'
      }
    });
  }

  all.sort((a, b) => a.rank - b.rank || a.langLabel.localeCompare(b.langLabel));
  const perLang = new Map<string, number>();
  const capped: SubtitleTrack[] = [];
  for (const entry of all) {
    const count = perLang.get(entry.langCode) ?? 0;
    const limit = normFilter && normFilter !== 'all' ? 12 : 3;
    if (count >= limit) continue;
    perLang.set(entry.langCode, count + 1);
    capped.push(entry.track);
    if (capped.length >= 36) break;
  }
  return capped;
}

export function createSubtitlesRouter(): Router {
  const router = Router();

  router.get('/search', async (req, res) => {
    const rawImdb = String(req.query.imdbId ?? '').trim();
    const tmdbId = Number(req.query.tmdbId ?? 0);
    const mediaTypeRaw = String(req.query.mediaType ?? 'MOVIE').toUpperCase();
    const query = String(req.query.query ?? '').trim();
    const lang = String(req.query.lang ?? '').trim();
    const season = Math.max(1, Number(req.query.season ?? 1));
    const episode = Math.max(1, Number(req.query.episode ?? 1));
    let isTv = mediaTypeRaw === 'TV' || mediaTypeRaw === 'SHOWS' || mediaTypeRaw === 'ANIME';

    try {
      let imdbId = rawImdb.startsWith('tt') ? rawImdb : '';

      if (!imdbId && query) {
        const searchRes = await tmdbGet<{ results?: Array<{ id: number; media_type?: string }> }>(
          `/search/multi?query=${encodeURIComponent(query)}&page=1`,
          10 * 60 * 1000
        ).catch(() => null);
        const match = (searchRes?.results ?? []).find(
          (r) => (r.media_type === 'movie' || r.media_type === 'tv') && r.id > 0
        );
        if (match) {
          isTv = match.media_type === 'tv';
          const ext = await tmdbGet<{ imdb_id?: string | null }>(
            `/${isTv ? 'tv' : 'movie'}/${match.id}/external_ids`,
            60 * 60 * 1000
          ).catch(() => null);
          if (ext?.imdb_id?.startsWith('tt')) imdbId = ext.imdb_id;
        }
      }

      if (!imdbId && Number.isInteger(tmdbId) && tmdbId > 0) {
        const ext = await tmdbGet<{ imdb_id?: string | null }>(
          `/${isTv ? 'tv' : 'movie'}/${tmdbId}/external_ids`,
          60 * 60 * 1000
        ).catch(() => null);
        if (ext?.imdb_id?.startsWith('tt')) imdbId = ext.imdb_id;
      }

      if (!imdbId) {
        res.json({ tracks: [], imdbId: '' });
        return;
      }

      const subUrl = isTv
        ? `${OPENSUBS_V3_BASE}/series/${imdbId}:${season}:${episode}.json`
        : `${OPENSUBS_V3_BASE}/movie/${imdbId}.json`;

      const data = await fetchResilientJson<{ subtitles?: OpenSubRawItem[] }>(subUrl, {
        headers: {
          'user-agent': 'MetaStream/3.0',
          accept: 'application/json'
        },
        cacheTtlMs: 30 * 60 * 1000
      });
      const tracks = parseOpenSubtitlesV3Tracks(data?.subtitles, lang);
      res.json({ tracks, imdbId });
    } catch (err) {
      res.status(502).json({ tracks: [], error: (err as Error).message });
    }
  });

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
