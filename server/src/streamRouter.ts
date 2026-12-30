import { Router } from 'express';
import {
  ANIME_SERVERS,
  STREAM_SERVERS,
  buildServerUrl,
  isManualOnlyServer,
  type StreamResolutionResponse
} from '@metaserch/shared';
import { resolveAniListIdsByTitle } from './anilistRouter.js';

/**
 * Resolves playback to third-party embed URLs without relaying media bytes through this server.
 */
export function createStreamRouter(): Router {
  const router = Router();

  router.get('/resolve', async (req, res) => {
    const tmdbId = Number(req.query.tmdbId ?? 0) || 0;
    const mediaType = String(req.query.mediaType ?? 'MOVIE').toUpperCase();
    const title = String(req.query.title ?? '').trim();
    const season = Math.max(1, Number(req.query.season ?? 1));
    const episode = Math.max(1, Number(req.query.episode ?? 1));
    const tmdbSeason = Math.max(1, Number(req.query.tmdbSeason ?? season) || season);
    const tmdbEpisode = Math.max(1, Number(req.query.tmdbEpisode ?? episode) || episode);
    let malId = Number(req.query.malId ?? 0) || 0;
    let aniListId = Number(req.query.aniListId ?? 0) || 0;
    const isDub = req.query.dub === 'true';
    const preferred = String(req.query.server ?? '').trim();

    const diagnostics: string[] = [];
    const isAnime = mediaType === 'ANIME';
    if (isAnime && malId <= 0 && (title || aniListId > 0)) {
      try {
        const resolved = await resolveAniListIdsByTitle(title || 'Anime', aniListId);
        if (resolved.malId > 0) malId = resolved.malId;
        if (resolved.aniListId > 0) aniListId = resolved.aniListId;
        diagnostics.push(`Resolved IDs mal=${malId} anilist=${aniListId}`);
      } catch (err) {
        diagnostics.push(`ID lookup warning: ${(err as Error).message}`);
      }
    }

    const baseList = isAnime ? ANIME_SERVERS : STREAM_SERVERS;
    const availableServers = baseList.map((srv) => {
      const usesTmdbOffset = !isAnime || (!srv.template.includes('{malId}') && !srv.template.includes('{aniListId}'));
      const urlSeason = usesTmdbOffset ? tmdbSeason : season;
      const urlEpisode = usesTmdbOffset ? tmdbEpisode : episode;
      let url = buildServerUrl(srv.template, srv.primaryDomain, {
        id: tmdbId,
        malId: malId || undefined,
        aniListId: aniListId || undefined,
        season: urlSeason,
        ep: urlEpisode
      });
      if (!isAnime && mediaType === 'TV') {
        if (srv.primaryDomain.includes('1337embed.wtf')) {
          url = `https://${srv.primaryDomain}/embed/series/${tmdbId}/${urlSeason}/${urlEpisode}`;
        } else if (srv.primaryDomain.includes('vivarium.st')) {
          url = `https://${srv.primaryDomain}/embed/tmdb-tv-${tmdbId}/${urlSeason}/${urlEpisode}`;
        } else if (srv.primaryDomain.includes('vidlink.pro') || srv.primaryDomain.includes('smashystream')) {
          url = `https://${srv.primaryDomain}/tv/${tmdbId}/${urlSeason}/${urlEpisode}`;
        } else {
          url = `https://${srv.primaryDomain}/embed/tv/${tmdbId}/${urlSeason}/${urlEpisode}`;
        }
      }
      return {
        name: srv.name,
        primaryDomain: srv.primaryDomain,
        embedUrl: url,
        requiresInWebViewPlayback: true,
        manualOnly: isManualOnlyServer(srv),
        isDub: srv.isDub
      };
    });

    const autoEligibleServers = availableServers.filter((s) => {
      if (isManualOnlyServer(s)) return false;
      if (isAnime && s.primaryDomain.includes('1337embed.wtf') && aniListId <= 0) return false;
      return true;
    });
    const autoPool = autoEligibleServers.length > 0 ? autoEligibleServers : availableServers;
    const trackFallback = isAnime
      ? autoPool.find((s) => Boolean(s.isDub) === isDub) ?? autoPool[0]
      : autoPool[0];
    const chosenServer = (preferred
      ? availableServers.find((s) => s.name === preferred && (!isAnime || Boolean(s.isDub) === isDub)) ?? trackFallback
      : trackFallback) ?? availableServers[0]!;

    const responsePayload: StreamResolutionResponse = {
      mode: 'embed',
      embedUrl: chosenServer.embedUrl,
      serverName: chosenServer.name,
      malId: malId || undefined,
      aniListId: aniListId || undefined,
      availableServers,
      diagnostics
    };
    res.json(responsePayload);
  });

  return router;
}
