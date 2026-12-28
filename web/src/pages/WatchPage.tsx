import { useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AUDIO_ENHANCE_PRESETS,
  SUBTITLE_STYLE_PRESETS,
  VIDEO_ENHANCE_PRESETS,
  isManualOnlyServer,
  resolveEmbedSandbox,
  type MediaDetails,
  type MediaItem,
  type SkipInterval,
  type StreamResolutionResponse,
  type SubtitleTrack,
  type VideoEnhancePresetId
} from '@metaserch/shared';
import { GlassPopoverSelect } from '../components/GlassPopoverSelect';
import {
  PlayerSettingsModal,
  type AudioTrackOption,
  type QualityOption,
  type SettingsDrawerTab
} from '../components/PlayerSettingsModal';
import { apiClient } from '../services/apiClient';
import {
  isTitleUnavailable,
  pickNextHealthyServer,
  recordTitleUnavailable
} from '../services/serverHealth';
import { applyWebAudioEnhance } from '../services/audioEnhanceWeb';
import {
  findActiveSkipInterval,
  parseVttCues,
  selectActiveCueTexts,
  type ParsedVttCue
} from '../services/subtitleParser';
import {
  WebGl2EnhancePipeline,
  computeEnhanceUniforms,
  getCssFallbackFilter
} from '../services/videoEnhanceGl';
import { applyVideoPreset, updatePreferences, upsertWatchHistory, useAppStore } from '../state/store';

function isSafeHttpsEmbedUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function WatchPage() {
  const { type = 'movie', id = '0' } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const store = useAppStore();
  const prefs = store.preferences;

  const numericId = Number(id) || 0;
  const season = Math.max(1, Number(searchParams.get('season') || 1));
  const episode = Math.max(1, Number(searchParams.get('episode') || 1));

  const navState = (location.state as { mediaItem?: MediaItem; details?: MediaDetails } | null);
  const [media, setMedia] = useState<MediaItem | undefined>(navState?.mediaItem);
  const [details, setDetails] = useState<MediaDetails | undefined>(navState?.details);
  const [detailsSettled, setDetailsSettled] = useState(Boolean(navState?.details));
  const [resolution, setResolution] = useState<StreamResolutionResponse | null>(null);
  const [isDub, setIsDub] = useState(false);
  const [selectedServer, setSelectedServer] = useState('');
  const [autoRouteOverride, setAutoRouteOverride] = useState(false);
  const [forceEmbed, setForceEmbed] = useState(true);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [failedServers, setFailedServers] = useState<string[]>([]);
  const [showNextServerHint, setShowNextServerHint] = useState(false);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsDrawerTab>('SOURCES');
  const [showShortcutsModal, setShowShortcutsModal] = useState(false);
  const [hudVisible, setHudVisible] = useState(true);
  const [locked, setLocked] = useState(false);
  const [cinemaLandscape, setCinemaLandscape] = useState(false);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [durationSec, setDurationSec] = useState(0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);

  const [qualities, setQualities] = useState<QualityOption[]>([]);
  const [activeQuality, setActiveQuality] = useState(-1);
  const [audioTracks, setAudioTracks] = useState<AudioTrackOption[]>([]);
  const [activeAudioTrack, setActiveAudioTrack] = useState(0);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [aspectFill, setAspectFill] = useState(false);
  const [seekBadge, setSeekBadge] = useState<string | null>(null);
  const [sessionVideoEnhance, setSessionVideoEnhance] = useState<VideoEnhancePresetId | null>(null);

  const [subtitles, setSubtitles] = useState<SubtitleTrack[]>([]);
  const [activeSubtitleUrl, setActiveSubtitleUrl] = useState<string | null>(null);
  const [parsedCues, setParsedCues] = useState<ParsedVttCue[]>([]);
  const [activeCueLines, setActiveCueLines] = useState<string[]>([]);
  const [skipIntervals, setSkipIntervals] = useState<SkipInterval[]>([]);
  const [activeSkip, setActiveSkip] = useState<SkipInterval | null>(null);
  const [glFallbackReason, setGlFallbackReason] = useState<string | null>(null);
  const [upNextCountdown, setUpNextCountdown] = useState<number | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const glPipelineRef = useRef<WebGl2EnhancePipeline | null>(null);
  const wasNativeFsRef = useRef(false);
  const sessionEnhanceExplicitRef = useRef(false);
  const hudHideTimerRef = useRef<number | null>(null);
  const osdTimerRef = useRef<number | null>(null);
  const lastSubtitleUrlRef = useRef<string | null>(null);
  const lastNonZeroVolumeRef = useRef<number>(1);
  const keydownHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {});
  const embedConfirmedRef = useRef(false);

  const isAniListRoute = type.toLowerCase() === 'anilist';
  const isAnime = isAniListRoute || String(media?.mediaType || type).toUpperCase() === 'ANIME';
  const isSeries = isAniListRoute || String(media?.mediaType || type).toUpperCase() !== 'MOVIE';
  const savedPreferredServer = isAnime ? prefs.preferredAnimeServer : prefs.preferredServer;
  const safePreferredServer = isManualOnlyServer({ name: savedPreferredServer }) ? '' : savedPreferredServer;
  const effectiveServer = selectedServer || (!autoRouteOverride ? safePreferredServer : '');
  const isManualServerPinned = Boolean(selectedServer) && !autoRouteOverride;
  const activeSeasonMeta = (details?.seasons ?? []).find((s) => s.seasonNumber === season);
  const timelineBadge = (() => {
    if (!isSeries) return '';
    const short = activeSeasonMeta?.shortLabel || `Season ${season}`;
    if (activeSeasonMeta?.entryFormat === 'MOVIE' && (activeSeasonMeta.episodeCount ?? 1) <= 1) {
      return short.replace(/^Movie:\s*/i, '').trim() || short;
    }
    const compact = short.startsWith('Season ') ? `S${short.slice(7).trim()}` : `S${activeSeasonMeta?.tvSeasonNumber || season}`;
    return `${compact}:E${episode}`;
  })();

  const effectiveVideoEnhanceMode = sessionVideoEnhance ?? prefs.videoEnhanceMode;
  const activeVideoPreset = VIDEO_ENHANCE_PRESETS.find((v) => v.id === effectiveVideoEnhanceMode) ?? VIDEO_ENHANCE_PRESETS[0]!;
  const activeAudioPreset = AUDIO_ENHANCE_PRESETS.find((a) => a.id === prefs.audioEnhanceMode) ?? AUDIO_ENHANCE_PRESETS[0]!;

  const bumpHud = () => {
    setHudVisible(true);
    if (hudHideTimerRef.current) window.clearTimeout(hudHideTimerRef.current);
    if (isPlaying) {
      hudHideTimerRef.current = window.setTimeout(() => setHudVisible(false), 4500);
    }
  };

  useEffect(() => {
    if (media && details) {
      setDetailsSettled(true);
      return;
    }
    apiClient
      .getMediaDetail(isAniListRoute ? 'ANILIST' : type.toUpperCase(), numericId)
      .then((res) => {
        setMedia(res);
        setDetails(res);
        setDetailsSettled(true);
      })
      .catch(() => setDetailsSettled(true));
  }, [type, numericId, media, details, isAniListRoute]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErrorMsg(null);
    setGlFallbackReason(null);
    setUpNextCountdown(null);
    sessionEnhanceExplicitRef.current = false;
    setSessionVideoEnhance(null);

    if (isAnime && season > 1 && !details && !detailsSettled && numericId > 0) {
      return () => {
        cancelled = true;
      };
    }

    const controller = new AbortController();
    const resolvedTmdbSeason = activeSeasonMeta?.tmdbSeasonNumber && activeSeasonMeta.tmdbEpisodeStart
      ? activeSeasonMeta.tmdbSeasonNumber
      : undefined;
    const resolvedTmdbEpisode = resolvedTmdbSeason && activeSeasonMeta?.tmdbEpisodeStart
      ? activeSeasonMeta.tmdbEpisodeStart + episode - 1
      : undefined;

    apiClient
      .resolveStream(
        {
          tmdbId: isAniListRoute ? (details?.tmdbId || 0) : numericId,
          mediaType: isAnime ? 'ANIME' : (media?.mediaType || type).toUpperCase(),
          title: activeSeasonMeta?.entryTitle || media?.title || details?.title || '',
          season,
          episode,
          tmdbSeason: resolvedTmdbSeason,
          tmdbEpisode: resolvedTmdbEpisode,
          malId: activeSeasonMeta?.malId || media?.malId,
          aniListId: activeSeasonMeta?.aniListId || media?.aniListId || (isAniListRoute ? numericId : undefined),
          server: effectiveServer || undefined,
          dub: isDub,
          mode: forceEmbed ? 'embed' : 'auto'
        },
        controller.signal
      )
      .then((res) => {
        if (cancelled) return;
        setResolution(res);
        setSubtitles(res.direct?.subtitles ?? []);
        const firstSub = res.direct?.subtitles?.[0] ?? null;
        setActiveSubtitleUrl(firstSub?.url ?? null);
        setSkipIntervals(res.direct?.skipIntervals ?? []);
        setLoading(false);

        const resolvedMalId = activeSeasonMeta?.malId || media?.malId || res.malId || 0;
        if (isAnime && resolvedMalId > 0) {
          apiClient.getAniSkip(resolvedMalId, episode).then((skipRes) => {
            if (!cancelled && skipRes.intervals.length > 0) {
              setSkipIntervals((prev) => [...prev, ...skipRes.intervals]);
            }
          }).catch(() => undefined);
        }
      })
      .catch((err: Error) => {
        if (err.name === 'AbortError' || cancelled) return;
        setErrorMsg(err.message);
        setLoading(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [numericId, type, isAniListRoute, isAnime, media?.title, media?.malId, media?.aniListId, details, detailsSettled, activeSeasonMeta?.malId, activeSeasonMeta?.aniListId, activeSeasonMeta?.entryTitle, activeSeasonMeta?.tmdbSeasonNumber, activeSeasonMeta?.tmdbEpisodeStart, season, episode, effectiveServer, isDub, forceEmbed]);

  useEffect(() => {
    if (!media || !resolution || resolution.mode !== 'embed' || !isSafeHttpsEmbedUrl(resolution.embedUrl)) return;
    upsertWatchHistory({
      mediaId: media.id || numericId,
      tmdbId: isAniListRoute ? 0 : numericId,
      aniListId: media.aniListId || (isAniListRoute ? numericId : resolution.aniListId),
      malId: media.malId || resolution.malId,
      mediaType: isAnime ? 'ANIME' : (media.mediaType || (type.toUpperCase() as MediaItem['mediaType'])),
      title: media.title || 'MetaStream',
      posterUrl: media.posterUrl || '',
      backdropUrl: media.backdropUrl || '',
      seasonNumber: isSeries ? season : 0,
      episodeNumber: isSeries ? episode : 0,
      episodeBadge: timelineBadge || undefined,
      positionMs: 0,
      durationMs: 0,
      updatedAt: Date.now(),
      serverName: resolution.serverName
    });
  }, [media, resolution, numericId, isAniListRoute, isAnime, isSeries, season, episode, timelineBadge, type]);

  useEffect(() => {
    if (!activeSubtitleUrl) {
      setParsedCues([]);
      setActiveCueLines([]);
      return;
    }
    const track = subtitles.find((s) => s.url === activeSubtitleUrl);
    const targetUrl = track?.vttProxyUrl || activeSubtitleUrl;
    const controller = new AbortController();
    fetch(targetUrl, { signal: controller.signal })
      .then((r) => (r.ok ? r.text() : ''))
      .then((text) => {
        setParsedCues(text ? parseVttCues(text) : []);
      })
      .catch(() => setParsedCues([]));
    return () => controller.abort();
  }, [activeSubtitleUrl, subtitles]);

  const activeDirectUrl = resolution?.mode === 'direct'
    ? resolution.direct?.proxiedUrl || resolution.direct?.streamUrl
    : undefined;

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !activeDirectUrl) return;

    video.crossOrigin = 'anonymous';
    video.playsInline = true;
    video.volume = 1;
    video.muted = false;
    lastNonZeroVolumeRef.current = 1;
    setVolume(1);
    setIsMuted(false);

    const resumeEntry = store.watchHistory.find((h) => {
      const idMatches = isAniListRoute
        ? (h.aniListId === numericId || h.mediaId === numericId)
        : (h.tmdbId === numericId);
      return idMatches && h.seasonNumber === (isSeries ? season : 0) && h.episodeNumber === (isSeries ? episode : 0);
    });
    const startSec = resumeEntry && resumeEntry.positionMs > 10_000 ? resumeEntry.positionMs / 1000 : 0;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    setQualities([]);
    setActiveQuality(-1);

    const isHlsSource = resolution?.direct?.mimeType === 'hls' || activeDirectUrl.includes('.m3u8');

    const seekStart = () => {
      video.volume = 1;
      video.muted = false;
      setVolume(1);
      setIsMuted(false);
      if (startSec > 0 && video.duration > startSec + 15) {
        video.currentTime = startSec;
      }
      setDurationSec(video.duration || 0);
      applyWebAudioEnhance(video, prefs.audioEnhanceMode);
    };

    if (isHlsSource && Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        maxBufferLength: 30,
        maxMaxBufferLength: 90,
        backBufferLength: 30,
        fragLoadingMaxRetry: 4,
        fragLoadingRetryDelay: 700,
        manifestLoadingMaxRetry: 3,
        levelLoadingMaxRetry: 3,
        nudgeMaxRetry: 5,
        highBufferWatchdogPeriod: 3
      });
      let networkRecoveryAttempts = 0;
      let mediaRecoveryAttempts = 0;
      hlsRef.current = hls;
      hls.loadSource(activeDirectUrl);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, (_evt, data) => {
        const opts: QualityOption[] = data.levels.map((lvl, idx) => ({
          index: idx,
          label: lvl.height ? `${lvl.height}p` : `Level ${idx + 1}`
        }));
        setQualities(opts);
        const aTracks = (hls.audioTracks || []).map((t, idx) => ({
          index: idx,
          label: t.name || t.lang || `Audio ${idx + 1}`
        }));
        setAudioTracks(aTracks);
        setActiveAudioTrack(hls.audioTrack >= 0 ? hls.audioTrack : 0);
        const highestHeight = Math.max(...data.levels.map((l) => l.height || 0), 0);
        if (prefs.autoCrispOnLowQuality && highestHeight > 0 && highestHeight <= 720 && prefs.videoEnhanceMode === 'OFF' && !sessionEnhanceExplicitRef.current) {
          setSessionVideoEnhance('CRISP_HD');
        }
        seekStart();
        void video.play().catch(() => undefined);
      });
      hls.on(Hls.Events.LEVEL_SWITCHED, (_evt, data) => {
        if (!prefs.autoCrispOnLowQuality || prefs.videoEnhanceMode !== 'OFF' || sessionEnhanceExplicitRef.current) return;
        const curH = hls.levels[data.level]?.height ?? 0;
        if (curH > 0 && curH <= 720) {
          setSessionVideoEnhance('CRISP_HD');
        } else if (curH > 720) {
          setSessionVideoEnhance(null);
        }
      });
      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (!data.fatal) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR && networkRecoveryAttempts < 2) {
          networkRecoveryAttempts += 1;
          hls.startLoad();
          return;
        }
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRecoveryAttempts < 1) {
          mediaRecoveryAttempts += 1;
          hls.recoverMediaError();
          return;
        }
        if (resolution?.embedUrl) {
          setForceEmbed(true);
        }
      });
      return () => {
        hls.destroy();
        hlsRef.current = null;
      };
    }

    video.src = activeDirectUrl;
    const onLoaded = () => {
      seekStart();
      void video.play().catch(() => undefined);
    };
    video.addEventListener('loadedmetadata', onLoaded, { once: true });
    return () => {
      video.removeEventListener('loadedmetadata', onLoaded);
      video.removeAttribute('src');
      video.load();
    };
  }, [activeDirectUrl]);

  const glActive = Boolean(activeDirectUrl) && effectiveVideoEnhanceMode !== 'OFF' && glFallbackReason === null;

  useEffect(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !glActive) {
      if (glPipelineRef.current) {
        glPipelineRef.current.dispose();
        glPipelineRef.current = null;
      }
      return;
    }

    const sharp = effectiveVideoEnhanceMode !== prefs.videoEnhanceMode
      ? activeVideoPreset.defaultSharpnessPercent
      : prefs.sharpnessPercent;
    const glow = effectiveVideoEnhanceMode !== prefs.videoEnhanceMode
      ? activeVideoPreset.defaultGlowPercent
      : prefs.glowPercent;
    const contrast = effectiveVideoEnhanceMode !== prefs.videoEnhanceMode
      ? activeVideoPreset.defaultContrastPercent
      : prefs.contrastPercent;

    const uniforms = computeEnhanceUniforms(effectiveVideoEnhanceMode, sharp, glow, contrast);

    if (!glPipelineRef.current) {
      glPipelineRef.current = new WebGl2EnhancePipeline(video, canvas, uniforms, (reason) => {
        setGlFallbackReason(reason);
      });
    } else {
      glPipelineRef.current.updateUniforms(uniforms);
    }
  }, [glActive, effectiveVideoEnhanceMode, prefs.videoEnhanceMode, prefs.sharpnessPercent, prefs.glowPercent, prefs.contrastPercent]);

  useEffect(() => {
    return () => {
      glPipelineRef.current?.dispose();
      glPipelineRef.current = null;
      if (hudHideTimerRef.current) window.clearTimeout(hudHideTimerRef.current);
      if (osdTimerRef.current) window.clearTimeout(osdTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !activeDirectUrl) return;
    let lastSavedMs = 0;

    const onPlay = () => {
      setIsPlaying(true);
      setIsBuffering(false);
    };
    const onPlaying = () => {
      setIsPlaying(true);
      setIsBuffering(false);
    };
    const onPause = () => {
      setIsPlaying(false);
      setHudVisible(true);
    };
    const onWaiting = () => setIsBuffering(true);
    const onSeeking = () => setIsBuffering(true);
    const onSeeked = () => {
      if (video.readyState >= 2) setIsBuffering(false);
    };
    const onCanPlay = () => setIsBuffering(false);

    const onTimeUpdate = () => {
      const curSec = video.currentTime || 0;
      if (video.readyState >= 3) setIsBuffering(false);
      setCurrentTimeSec(curSec);
      if (video.duration && Number.isFinite(video.duration)) {
        setDurationSec(video.duration);
      }

      const lines = selectActiveCueTexts(parsedCues, curSec, prefs.subtitleOffsetMs);
      setActiveCueLines(lines);

      const skipHit = findActiveSkipInterval(skipIntervals, curSec);
      if (skipHit && prefs.autoSkipIntro) {
        video.currentTime = skipHit.endTimeSec;
        setActiveSkip(null);
      } else {
        setActiveSkip(skipHit);
      }

      if (isSeries && prefs.autoPlayNext && video.duration > 30 && video.duration - curSec <= 12) {
        setUpNextCountdown(Math.max(1, Math.ceil(video.duration - curSec)));
      } else {
        setUpNextCountdown(null);
      }

      const now = Date.now();
      if (now - lastSavedMs >= 5000 && curSec > 2) {
        lastSavedMs = now;
        upsertWatchHistory({
          mediaId: media?.id || numericId,
          tmdbId: isAniListRoute ? 0 : numericId,
          aniListId: media?.aniListId || (isAniListRoute ? numericId : resolution?.aniListId),
          malId: media?.malId || resolution?.malId,
          mediaType: isAnime ? 'ANIME' : (media?.mediaType || (type.toUpperCase() as MediaItem['mediaType'])),
          title: media?.title || 'MetaSerch Stream',
          posterUrl: media?.posterUrl || '',
          backdropUrl: media?.backdropUrl || '',
          seasonNumber: isSeries ? season : 0,
          episodeNumber: isSeries ? episode : 0,
          episodeBadge: timelineBadge || undefined,
          positionMs: Math.round(curSec * 1000),
          durationMs: Math.round((video.duration || 0) * 1000),
          updatedAt: now,
          serverName: resolution?.serverName
        });
      }
    };

    const goNextEpisode = () => {
      if (!isSeries) return;
      const curSeasonMeta = details?.seasons?.find((s) => s.seasonNumber === season);
      const nextSeasonMeta = details?.seasons?.find((s) => s.seasonNumber === season + 1);
      if (curSeasonMeta && episode >= curSeasonMeta.episodeCount && nextSeasonMeta) {
        setSearchParams({ season: String(season + 1), episode: '1' });
      } else {
        setSearchParams({ season: String(season), episode: String(episode + 1) });
      }
    };

    const onEnded = () => {
      if (isSeries && prefs.autoPlayNext) {
        goNextEpisode();
      }
    };

    video.addEventListener('play', onPlay);
    video.addEventListener('playing', onPlaying);
    video.addEventListener('pause', onPause);
    video.addEventListener('waiting', onWaiting);
    video.addEventListener('seeking', onSeeking);
    video.addEventListener('seeked', onSeeked);
    video.addEventListener('canplay', onCanPlay);
    video.addEventListener('timeupdate', onTimeUpdate);
    video.addEventListener('ended', onEnded);
    return () => {
      video.removeEventListener('play', onPlay);
      video.removeEventListener('playing', onPlaying);
      video.removeEventListener('pause', onPause);
      video.removeEventListener('waiting', onWaiting);
      video.removeEventListener('seeking', onSeeking);
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('canplay', onCanPlay);
      video.removeEventListener('timeupdate', onTimeUpdate);
      video.removeEventListener('ended', onEnded);
    };
  }, [activeDirectUrl, parsedCues, skipIntervals, prefs.subtitleOffsetMs, prefs.autoSkipIntro, prefs.autoPlayNext, isSeries, isAniListRoute, isAnime, season, episode, details]);

  const showOsd = (text: string) => {
    setSeekBadge(text);
    if (osdTimerRef.current) window.clearTimeout(osdTimerRef.current);
    osdTimerRef.current = window.setTimeout(() => setSeekBadge(null), 950);
  };

  const setPlayerVolume = (rawVol: number, mutedOverride?: boolean) => {
    const video = videoRef.current;
    if (!video) return;
    const clamped = Math.max(0, Math.min(1, Number(rawVol.toFixed(2))));
    const nextMuted = mutedOverride ?? (clamped === 0);
    video.volume = clamped;
    video.muted = nextMuted;
    if (clamped > 0) lastNonZeroVolumeRef.current = clamped;
    setVolume(clamped);
    setIsMuted(nextMuted);
    showOsd(nextMuted ? 'Muted' : `Volume ${Math.round(clamped * 100)}%`);
  };

  const stepPlaybackSpeed = (deltaIdx: number) => {
    const video = videoRef.current;
    if (!video) return;
    const steps = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
    const curIdx = steps.reduce((best, s, i) => (Math.abs(s - playbackSpeed) < Math.abs(steps[best]! - playbackSpeed) ? i : best), 3);
    const next = steps[Math.max(0, Math.min(steps.length - 1, curIdx + deltaIdx))]!;
    video.playbackRate = next;
    setPlaybackSpeed(next);
    showOsd(`Speed ${next}x`);
  };

  const toggleSubtitlesShortcut = () => {
    if (activeSubtitleUrl) {
      lastSubtitleUrlRef.current = activeSubtitleUrl;
      setActiveSubtitleUrl(null);
      showOsd('Subtitles OFF');
    } else if (subtitles.length > 0) {
      const target = (lastSubtitleUrlRef.current && subtitles.some((s) => s.url === lastSubtitleUrlRef.current)
        ? lastSubtitleUrlRef.current
        : subtitles[0]!.url);
      setActiveSubtitleUrl(target);
      showOsd('Subtitles ON');
    } else {
      showOsd('No Subtitles');
    }
  };

  const togglePiPShortcut = async () => {
    const video = videoRef.current as (HTMLVideoElement & { requestPictureInPicture?: () => Promise<unknown> }) | null;
    if (!video) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
        showOsd('Exit Picture-in-Picture');
      } else if (typeof video.requestPictureInPicture === 'function') {
        await video.requestPictureInPicture();
        showOsd('Picture-in-Picture');
      }
    } catch {
      // PiP unavailable
    }
  };

  const cycleVideoEnhanceShortcut = () => {
    const order: VideoEnhancePresetId[] = ['OFF', 'CRISP_HD', 'FOUR_K_GLOW', 'ANIME_ULTRA'];
    const curIdx = Math.max(0, order.indexOf(effectiveVideoEnhanceMode));
    const nextMode = order[(curIdx + 1) % order.length]!;
    const preset = VIDEO_ENHANCE_PRESETS.find((v) => v.id === nextMode) ?? VIDEO_ENHANCE_PRESETS[0]!;
    sessionEnhanceExplicitRef.current = true;
    setSessionVideoEnhance(nextMode);
    applyVideoPreset(nextMode);
    showOsd(`Enhance: ${preset.title}`);
  };

  keydownHandlerRef.current = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const target = e.target as HTMLElement | null;
    const isTextInput = Boolean(
      target && (
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable ||
        (target.tagName === 'INPUT' && (target as HTMLInputElement).type !== 'range' && (target as HTMLInputElement).type !== 'button')
      )
    );
    if (isTextInput && e.key !== 'Escape') return;

    if (e.key === 'Escape') {
      if (showShortcutsModal) { setShowShortcutsModal(false); return; }
      if (settingsOpen) { setSettingsOpen(false); return; }
      if (locked) { setLocked(false); showOsd('Controls Unlocked'); return; }
      if (document.fullscreenElement) { void toggleFullscreen(); return; }
      if (cinemaLandscape) { setCinemaLandscape(false); showOsd('Default View'); return; }
      return;
    }

    if (e.key === '?' || e.key === 'h' || e.key === 'H') {
      e.preventDefault();
      setShowShortcutsModal((prev) => !prev);
      return;
    }

    if (locked || showShortcutsModal) return;

    const blurBtn = () => {
      const active = document.activeElement as HTMLElement | null;
      if (active && (active.tagName === 'BUTTON' || (active.tagName === 'INPUT' && (active as HTMLInputElement).type === 'range'))) {
        active.blur();
      }
    };

    const key = e.key;
    const lower = key.toLowerCase();

    if (lower === 'f') {
      e.preventDefault();
      blurBtn();
      if (document.fullscreenElement) {
        wasNativeFsRef.current = false;
        setCinemaLandscape(false);
        awaitExitFullscreen();
        showOsd('Exit Fullscreen');
      } else {
        setCinemaLandscape(true);
        const el = stageRef.current;
        if (el && typeof el.requestFullscreen === 'function') {
          el.requestFullscreen().then(() => {
            if (document.fullscreenElement === el) wasNativeFsRef.current = true;
          }).catch(() => undefined);
        }
        showOsd('Fullscreen');
      }
      return;
    }
    if (lower === 't') {
      e.preventDefault();
      blurBtn();
      if (document.fullscreenElement) {
        wasNativeFsRef.current = false;
        void document.exitFullscreen().catch(() => undefined);
        setCinemaLandscape(true);
        showOsd('Theater Mode');
      } else {
        setCinemaLandscape((prev) => {
          const next = !prev;
          showOsd(next ? 'Theater Mode' : 'Default View');
          return next;
        });
      }
      return;
    }
    if (lower === 'w' || lower === 'z') {
      e.preventDefault();
      setAspectFill((prev) => {
        const next = !prev;
        showOsd(next ? 'Screen: Fill (Zoom)' : 'Screen: Fit (Original)');
        return next;
      });
      return;
    }
    if (lower === 'i' && videoRef.current) {
      e.preventDefault();
      void togglePiPShortcut();
      return;
    }

    const video = videoRef.current;
    if (!video || !activeDirectUrl) return;

    if (e.code === 'Space' || lower === 'k') {
      e.preventDefault();
      blurBtn();
      bumpHud();
      if (video.paused) {
        void video.play().catch(() => undefined);
        showOsd('Playing');
      } else {
        video.pause();
        showOsd('Paused');
      }
      return;
    }
    if (lower === 'j') { e.preventDefault(); blurBtn(); seekBy(-10); return; }
    if (lower === 'l') { e.preventDefault(); blurBtn(); seekBy(10); return; }
    if (key === 'ArrowLeft') { e.preventDefault(); blurBtn(); seekBy(e.shiftKey ? -30 : -5); return; }
    if (key === 'ArrowRight') { e.preventDefault(); blurBtn(); seekBy(e.shiftKey ? 30 : 5); return; }
    if (key === 'ArrowUp') {
      e.preventDefault();
      blurBtn();
      setPlayerVolume((video.muted ? 0 : video.volume) + (e.shiftKey ? 0.1 : 0.05), false);
      return;
    }
    if (key === 'ArrowDown') {
      e.preventDefault();
      blurBtn();
      setPlayerVolume(video.volume - (e.shiftKey ? 0.1 : 0.05));
      return;
    }
    if (lower === 'm') {
      e.preventDefault();
      blurBtn();
      if (video.muted || video.volume === 0) {
        setPlayerVolume(1, false);
      } else {
        setPlayerVolume(1, true);
      }
      return;
    }
    if (lower === 'c') { e.preventDefault(); blurBtn(); toggleSubtitlesShortcut(); return; }
    if (lower === 'v') { e.preventDefault(); blurBtn(); cycleVideoEnhanceShortcut(); return; }
    if (lower === 'n' && isSeries) { e.preventDefault(); blurBtn(); showOsd('Next Episode'); goEpisodeStep(1); return; }
    if (lower === 'p' && isSeries && episode > 1) { e.preventDefault(); blurBtn(); showOsd('Previous Episode'); goEpisodeStep(-1); return; }
    if ((lower === 's' || key === 'Enter') && activeSkip) {
      e.preventDefault();
      blurBtn();
      video.currentTime = activeSkip.endTimeSec;
      setActiveSkip(null);
      showOsd(`Skipped ${activeSkip.type.toUpperCase()}`);
      return;
    }
    if (key === '>' || key === ']') { e.preventDefault(); stepPlaybackSpeed(1); return; }
    if (key === '<' || key === '[') { e.preventDefault(); stepPlaybackSpeed(-1); return; }
    if (key === 'Backspace') {
      e.preventDefault();
      video.playbackRate = 1;
      setPlaybackSpeed(1);
      showOsd('Speed 1x');
      return;
    }
    if (key === ',' && !e.shiftKey) {
      e.preventDefault();
      video.currentTime = Math.max(0, video.currentTime - 1 / 24);
      showOsd('-1 Frame');
      return;
    }
    if (key === '.' && !e.shiftKey) {
      e.preventDefault();
      video.currentTime = Math.min(video.duration || Infinity, video.currentTime + 1 / 24);
      showOsd('+1 Frame');
      return;
    }
    if (key === 'Home') {
      e.preventDefault();
      video.currentTime = 0;
      showOsd('Jump 0%');
      return;
    }
    if (key === 'End' && Number.isFinite(video.duration) && video.duration > 0) {
      e.preventDefault();
      video.currentTime = Math.max(0, video.duration - 5);
      showOsd('Near End');
      return;
    }
    if (!e.shiftKey && /^[0-9]$/.test(key) && Number.isFinite(video.duration) && video.duration > 0) {
      e.preventDefault();
      const pct = Number(key) * 10;
      video.currentTime = (pct / 100) * video.duration;
      showOsd(`Jump ${pct}%`);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => keydownHandlerRef.current(e);
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      if (document.fullscreenElement) {
        wasNativeFsRef.current = true;
      } else if (wasNativeFsRef.current) {
        wasNativeFsRef.current = false;
        setCinemaLandscape(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const awaitExitFullscreen = () => {
    void document.exitFullscreen().catch(() => undefined);
  };

  const toggleFullscreen = async () => {
    const el = stageRef.current;
    const vid = videoRef.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    if (document.fullscreenElement) {
      wasNativeFsRef.current = false;
      setCinemaLandscape(false);
      await document.exitFullscreen().catch(() => undefined);
      return;
    }
    if (cinemaLandscape) {
      setCinemaLandscape(false);
      return;
    }
    setCinemaLandscape(true);
    if (el && typeof el.requestFullscreen === 'function') {
      try {
        await el.requestFullscreen();
        if (document.fullscreenElement === el) {
          wasNativeFsRef.current = true;
        }
        return;
      } catch {
        // Stay in Cinema Landscape CSS mode
      }
    }
    if (vid && typeof vid.webkitEnterFullscreen === 'function' && !glActive) {
      try {
        vid.webkitEnterFullscreen();
      } catch {
        // Stay in Cinema Landscape CSS mode
      }
    }
  };

  const togglePlayPause = () => {
    const video = videoRef.current;
    if (!video) return;
    bumpHud();
    if (video.paused) void video.play().catch(() => undefined);
    else video.pause();
  };

  const seekBy = (deltaSec: number) => {
    const video = videoRef.current;
    if (!video) return;
    bumpHud();
    video.currentTime = Math.max(0, Math.min(video.duration || Infinity, video.currentTime + deltaSec));
    showOsd(deltaSec > 0 ? `+${deltaSec}s` : `${deltaSec}s`);
  };

  const goEpisodeStep = (delta: number) => {
    const curSeasonMeta = details?.seasons?.find((s) => s.seasonNumber === season);
    const nextSeasonMeta = details?.seasons?.find((s) => !s.isUpcoming && s.seasonNumber > season);
    if (delta > 0 && curSeasonMeta && episode >= curSeasonMeta.episodeCount && nextSeasonMeta) {
      setSearchParams({ season: String(nextSeasonMeta.seasonNumber), episode: '1' }, { replace: true });
    } else {
      setSearchParams({ season: String(season), episode: String(Math.max(1, episode + delta)) }, { replace: true });
    }
  };

  const openDrawerTab = (t: SettingsDrawerTab) => {
    setSettingsTab(t);
    setSettingsOpen(true);
  };

  const activeSubPreset = SUBTITLE_STYLE_PRESETS.find((s) => s.id === prefs.subtitlePresetId) ?? SUBTITLE_STYLE_PRESETS[0]!;
  const safeEmbed = isSafeHttpsEmbedUrl(resolution?.embedUrl);
  const visibleQuickServers = useMemo(
    () => (resolution?.availableServers ?? []).filter((srv) => !isAnime || Boolean(srv.isDub) === isDub),
    [resolution?.availableServers, isAnime, isDub]
  );
  const autoSelectableServers = useMemo(
    () => visibleQuickServers.filter((srv) => !isManualOnlyServer(srv)),
    [visibleQuickServers]
  );
  const activeResolvedServer = visibleQuickServers.find(
    (srv) => srv.name === (resolution?.serverName || effectiveServer)
  );
  const isActiveManualOnly =
    isManualOnlyServer(activeResolvedServer) || isManualOnlyServer({ name: selectedServer });
  const quickServerOptions = useMemo(() => ([
    {
      value: '__AUTO__',
      label: resolution?.serverName && !isActiveManualOnly
        ? `Auto (${resolution.serverName})`
        : 'Auto (Fastest)'
    },
    ...autoSelectableServers.map((srv) => ({ value: srv.name, label: srv.name }))
  ]), [autoSelectableServers, resolution?.serverName, isActiveManualOnly]);
  const stageBackdrop = media?.backdropUrl || media?.posterUrl || '';

  const titleCooldownKey = `${isAnime ? 'anime' : type}:${numericId}:s${season}e${episode}:${isDub ? 'dub' : 'sub'}`;

  const advanceToNextServer = (reason: string) => {
    const activeName = resolution?.serverName || effectiveServer;
    const activeDomain = resolution?.availableServers.find((s) => s.name === activeName)?.primaryDomain || '';
    if (
      activeDomain &&
      /404|410|500|fail|error|unavailable|wont-play/i.test(reason)
    ) {
      recordTitleUnavailable(activeDomain, titleCooldownKey);
    }
    const nextFailed = activeName && !failedServers.includes(activeName)
      ? [...failedServers, activeName]
      : failedServers;
    setFailedServers(nextFailed);
    const candidate = pickNextHealthyServer(
      autoSelectableServers,
      titleCooldownKey,
      activeName,
      nextFailed
    );
    if (!candidate) {
      showOsd('No other servers left for this title');
      return;
    }
    embedConfirmedRef.current = false;
    setShowNextServerHint(false);
    setSelectedServer(candidate.name);
    setAutoRouteOverride(false);
    setForceEmbed(Boolean(candidate.requiresInWebViewPlayback ?? true));
    showOsd(`Switched to ${candidate.name} (${reason})`);
  };

  useEffect(() => {
    if (!resolution || isManualServerPinned || loading || errorMsg) return;
    const activeSrv = resolution.availableServers.find((s) => s.name === resolution.serverName);
    if (activeSrv && isTitleUnavailable(activeSrv.primaryDomain, titleCooldownKey)) {
      const next = pickNextHealthyServer(
        autoSelectableServers,
        titleCooldownKey,
        activeSrv.name,
        failedServers
      );
      if (next && next.name !== activeSrv.name && !failedServers.includes(next.name)) {
        setFailedServers((prev) => [...prev, activeSrv.name]);
        setSelectedServer(next.name);
        setAutoRouteOverride(false);
        setForceEmbed(Boolean(next.requiresInWebViewPlayback ?? true));
      }
    }
  }, [resolution, isManualServerPinned, loading, errorMsg, titleCooldownKey, autoSelectableServers, failedServers]);

  useEffect(() => {
    setFailedServers([]);
    setShowNextServerHint(false);
    embedConfirmedRef.current = false;
  }, [numericId, type, season, episode, isDub]);

  useEffect(() => {
    if (loading || errorMsg || activeDirectUrl || !safeEmbed) {
      setShowNextServerHint(false);
      return;
    }
    embedConfirmedRef.current = false;
    setShowNextServerHint(false);
    const timer = window.setTimeout(() => {
      if (!embedConfirmedRef.current && visibleQuickServers.length > 1) {
        setShowNextServerHint(true);
      }
    }, 8500);
    const onMessage = (event: MessageEvent) => {
      const payload = event.data as { ns?: string; channel?: string; type?: string; data?: { event?: string; reason?: string } } | null;
      if (!payload || typeof payload !== 'object') return;
      if (
        payload.type === 'MEDIA_DATA' ||
        payload.type === 'LIGHTSERV' ||
        payload.type === 'watching-log' ||
        payload.ns === 'anipm.player' ||
        payload.channel === 'megacloud' ||
        payload.type === 'vidrift:progress' ||
        payload.type === 'vidrift:unpaused' ||
        payload.type === 'vidrift:state'
      ) {
        embedConfirmedRef.current = true;
        setShowNextServerHint(false);
        return;
      }
      if (payload.type === 'vidrift:wont-play' && !isManualServerPinned && !embedConfirmedRef.current) {
        advanceToNextServer('Auto failover');
        return;
      }
      if (payload.type === 'PLAYER_EVENT' && payload.data) {
        const ev = String(payload.data.event || '').toLowerCase();
        if (ev === 'play' || ev === 'playing' || ev === 'timeupdate' || ev === 'loaded' || ev === 'canplay') {
          embedConfirmedRef.current = true;
          setShowNextServerHint(false);
        } else if (ev === 'error' && !isManualServerPinned && !embedConfirmedRef.current) {
          advanceToNextServer('Auto failover');
        }
      }
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('message', onMessage);
    };
  }, [loading, errorMsg, activeDirectUrl, safeEmbed, resolution?.embedUrl, isManualServerPinned, visibleQuickServers.length]);

  return (
    <div
      ref={stageRef}
      tabIndex={-1}
      className={cinemaLandscape ? 'cinema-landscape' : ''}
      onMouseMove={bumpHud}
      onClick={(e) => {
        // Release focus from clicked HUD buttons / seek slider so keyboard shortcuts never re-trigger the last mouse action.
        const target = e.target as HTMLElement | null;
        if (!target) return;
        const btn = target.closest('button') as HTMLButtonElement | null;
        if (btn && !btn.closest('.player-drawer-panel') && !btn.closest('.modal-sheet')) {
          window.requestAnimationFrame(() => {
            btn.blur();
            stageRef.current?.focus({ preventScroll: true });
          });
        }
      }}
      style={{
        height: '100dvh',
        maxHeight: '100dvh',
        background: '#050811',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        position: 'relative'
      }}
    >
      {/* Top Overlay Header matching 13_player_hud_controls.png */}
      {(!activeDirectUrl || hudVisible || locked) && (
        <header className={`player-hud-top ${!activeDirectUrl ? 'player-hud-embed-bar' : ''}`}>
          <div className="player-hud-left">
            {!locked && (
              <button
                className="circle-icon-btn player-hud-icon-btn"
                onClick={() => (location.key !== 'default' ? navigate(-1) : navigate('/'))}
                aria-label="Back"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                  <polyline points="15,18 9,12 15,6" />
                </svg>
              </button>
            )}
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="player-title-line">
                {media?.title || 'MetaStream Player'}
                {isSeries
                  ? activeSeasonMeta?.shortLabel
                    ? activeSeasonMeta.entryFormat === 'MOVIE'
                      ? ` • ${activeSeasonMeta.shortLabel}`
                      : ` • ${activeSeasonMeta.shortLabel} • E${episode}`
                    : ` • S${season}:E${episode}`
                  : ''}
              </div>
              <div className="player-subtitle-line">
                {resolution
                  ? isActiveManualOnly
                    ? (resolution.mode === 'direct' ? 'Direct Stream' : 'Embedded')
                    : `${resolution.serverName} • ${resolution.mode === 'direct' ? 'Direct Stream' : 'Embedded'}`
                  : 'Resolving stream...'}
                {effectiveVideoEnhanceMode !== 'OFF' && !glFallbackReason ? ` • ${activeVideoPreset.title}` : ''}
              </div>
            </div>
          </div>

          <div className="player-hud-right">
            {!locked && isSeries && (
              <div className="pill-btn player-ep-pill" style={{ padding: '4px 10px', background: 'rgba(10, 18, 34, 0.78)', fontSize: '0.76rem', minHeight: 40 }}>
                <button disabled={episode <= 1} onClick={() => goEpisodeStep(-1)} style={{ fontSize: '0.74rem', padding: '4px 6px' }}>
                  Prev
                </button>
                <span style={{ color: 'var(--stroke-subtle)' }}>|</span>
                <span style={{ fontSize: '0.76rem', fontWeight: 800 }}>
                  {activeSeasonMeta?.shortLabel
                    ? activeSeasonMeta.entryFormat === 'MOVIE'
                      ? activeSeasonMeta.shortLabel
                      : `${activeSeasonMeta.shortLabel} • E${episode}`
                    : `S${season}:E${episode}`}
                </span>
                <span style={{ color: 'var(--stroke-subtle)' }}>|</span>
                <button onClick={() => goEpisodeStep(1)} style={{ fontSize: '0.74rem', padding: '4px 6px' }}>
                  Next
                </button>
              </div>
            )}

            {!locked && (
              <button
                className="circle-icon-btn player-hud-icon-btn player-desktop-only-btn"
                onClick={() => setShowShortcutsModal(true)}
                aria-label="Keyboard shortcuts"
                title="Keyboard Shortcuts (?)"
              >
                <span style={{ fontWeight: 800, fontSize: '0.9rem' }}>?</span>
              </button>
            )}

            {!locked && (
              <button
                className="circle-icon-btn player-hud-icon-btn"
                onClick={() => {
                  setReloadNonce((n) => n + 1);
                  showOsd('Reloading stream...');
                }}
                aria-label="Reload stream"
                title="Reload Stream"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <polyline points="23 4 23 10 17 10" />
                  <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
                </svg>
              </button>
            )}

            {!locked && activeDirectUrl && (
              <button className="circle-icon-btn player-hud-icon-btn" onClick={() => openDrawerTab('SOURCES')} aria-label="Player Settings" title="Settings & Servers">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="12" cy="12" r="3" />
                  <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                </svg>
              </button>
            )}

            {!locked && !activeDirectUrl && (
              <>
                {quickServerOptions.length > 1 && (
                  <div className="player-quick-server-select">
                    <GlassPopoverSelect
                      ariaLabel="Quick switch streaming server"
                      labelPrefix="Server"
                      anyLabel="Switch"
                      value={isManualServerPinned ? (isActiveManualOnly ? '__MANUAL_HIDDEN__' : selectedServer) : '__AUTO__'}
                      onChange={(val) => {
                        if (val === '__AUTO__') {
                          setFailedServers([]);
                          setSelectedServer('');
                          setAutoRouteOverride(true);
                          setForceEmbed(true);
                        } else {
                          const targetSrv = visibleQuickServers.find((s) => s.name === val);
                          setSelectedServer(val);
                          setAutoRouteOverride(false);
                          setForceEmbed(Boolean(targetSrv?.requiresInWebViewPlayback ?? true));
                        }
                      }}
                      options={quickServerOptions}
                      style={{ minHeight: 40, padding: '6px 12px', fontSize: '0.8rem' }}
                    />
                  </div>
                )}
                <button
                  className="circle-icon-btn player-hud-icon-btn"
                  onClick={() => void toggleFullscreen()}
                  aria-label={cinemaLandscape ? 'Exit Cinema Fullscreen' : 'Enter Fullscreen'}
                  title={cinemaLandscape ? 'Exit Cinema (F)' : 'Fullscreen (F)'}
                >
                  {cinemaLandscape ? (
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                      <polyline points="4 14 10 14 10 20" />
                      <polyline points="20 10 14 10 14 4" />
                      <line x1="14" y1="10" x2="21" y2="3" />
                      <line x1="3" y1="21" x2="10" y2="14" />
                    </svg>
                  ) : (
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                      <polyline points="15 3 21 3 21 9" />
                      <polyline points="9 21 3 21 3 15" />
                      <line x1="21" y1="3" x2="14" y2="10" />
                      <line x1="3" y1="21" x2="10" y2="14" />
                    </svg>
                  )}
                </button>
                <button
                  className="pill-btn active player-hud-servers-btn"
                  onClick={() => openDrawerTab('SOURCES')}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                    <rect x="2" y="3" width="20" height="7" rx="2" />
                    <rect x="2" y="14" width="20" height="7" rx="2" />
                  </svg>
                  <span>Servers</span>
                </button>
              </>
            )}

            {locked && (
              <button className="pill-btn primary" onClick={() => setLocked(false)}>
                Unlock Controls
              </button>
            )}
          </div>
        </header>
      )}

      {/* Video / WebGL2 / Embed Stage */}
      <div
        style={{
          position: 'relative',
          flex: 1,
          minHeight: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#000000',
          overflow: 'hidden'
        }}
        onClick={() => {
          if (activeDirectUrl && !locked) {
            setHudVisible((prev) => {
              const next = !prev;
              if (hudHideTimerRef.current) window.clearTimeout(hudHideTimerRef.current);
              if (next && isPlaying) {
                hudHideTimerRef.current = window.setTimeout(() => setHudVisible(false), 4500);
              }
              return next;
            });
          }
        }}
      >
        {loading && (
          <div className="player-loading-stage">
            {stageBackdrop && (
              <img
                src={stageBackdrop}
                alt=""
                aria-hidden="true"
                className="player-loading-backdrop"
                referrerPolicy="no-referrer"
              />
            )}
            <div className="player-loading-card">
              <svg className="hud-spinner" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="var(--accent-cyan)" strokeWidth="2.5">
                <circle cx="12" cy="12" r="9" strokeOpacity="0.22" />
                <path d="M21 12a9 9 0 0 0-9-9" strokeLinecap="round" />
              </svg>
              <div style={{ fontWeight: 700, fontSize: '0.94rem' }}>
                Connecting to {isManualOnlyServer({ name: effectiveServer }) ? 'selected server' : (effectiveServer || 'streaming sources')}...
              </div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                Switch servers any time from the top bar
              </div>
            </div>
          </div>
        )}

        {!loading && errorMsg && (
          <div className="surface-card" style={{ padding: 20, maxWidth: 460, textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ marginBottom: 10, fontWeight: 700 }}>Stream Unavailable</div>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>{errorMsg}</p>
            <button className="pill-btn active" onClick={() => openDrawerTab('SOURCES')}>
              Choose Another Server
            </button>
          </div>
        )}

        {!loading && !errorMsg && activeDirectUrl && (
          <>
            <video
              ref={videoRef}
              playsInline
              crossOrigin="anonymous"
              onDoubleClick={(e) => {
                if (locked) return;
                const rect = e.currentTarget.getBoundingClientRect();
                seekBy(e.clientX - rect.left < rect.width / 2 ? -10 : 10);
              }}
              style={{
                width: '100%',
                height: '100%',
                objectFit: aspectFill ? 'cover' : 'contain',
                opacity: glActive ? 0.001 : 1,
                position: glActive ? 'absolute' : 'relative',
                pointerEvents: glActive ? 'none' : 'auto',
                filter: !glActive && effectiveVideoEnhanceMode !== 'OFF'
                  ? getCssFallbackFilter(effectiveVideoEnhanceMode)
                  : undefined
              }}
            />

            {glActive && (
              <canvas
                ref={canvasRef}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  if (locked) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  seekBy(e.clientX - rect.left < rect.width / 2 ? -10 : 10);
                }}
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: aspectFill ? 'cover' : 'contain',
                  display: 'block'
                }}
              />
            )}

            {hudVisible && !locked && (
              <div className="player-hud-center" onClick={(e) => e.stopPropagation()}>
                <button className="hud-round-btn" onClick={() => seekBy(-10)} aria-label="Rewind 10 seconds">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                    <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                    <polyline points="3,3 3,8 8,8" />
                  </svg>
                </button>
                <button className="hud-play-btn" onClick={togglePlayPause} aria-label={isPlaying ? 'Pause' : 'Play'}>
                  {isBuffering ? (
                    <svg className="hud-spinner" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6">
                      <circle cx="12" cy="12" r="9" strokeOpacity="0.25" />
                      <path d="M21 12a9 9 0 0 0-9-9" strokeLinecap="round" />
                    </svg>
                  ) : isPlaying ? (
                    <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor">
                      <rect x="6" y="5" width="4" height="14" rx="1" />
                      <rect x="14" y="5" width="4" height="14" rx="1" />
                    </svg>
                  ) : (
                    <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor">
                      <polygon points="8,5 20,12 8,19" />
                    </svg>
                  )}
                </button>
                <button className="hud-round-btn" onClick={() => seekBy(10)} aria-label="Forward 10 seconds">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                    <path d="M21 12a9 9 0 1 1-3-6.7L21 8" />
                    <polyline points="21,3 21,8 16,8" />
                  </svg>
                </button>
              </div>
            )}

            {seekBadge && (
              <div
                role="status"
                aria-live="polite"
                style={{
                  position: 'absolute',
                  top: hudVisible && !locked ? 74 : 26,
                  left: '50%',
                  transform: 'translateX(-50%)',
                  background: 'rgba(6, 10, 20, 0.88)',
                  border: '1px solid rgba(25, 198, 230, 0.38)',
                  color: '#eef3fb',
                  padding: '8px 16px',
                  borderRadius: 999,
                  fontSize: '0.88rem',
                  fontWeight: 800,
                  zIndex: 35,
                  pointerEvents: 'none',
                  boxShadow: '0 6px 20px rgba(0, 0, 0, 0.55)'
                }}
              >
                {seekBadge}
              </div>
            )}

            {activeCueLines.length > 0 && (
              <div
                style={{
                  position: 'absolute',
                  bottom: (() => {
                    const pos = prefs.subtitlePosition || 'NORMAL';
                    const base = hudVisible && !locked ? 112 : 28;
                    if (pos === 'LOW') return Math.max(12, base - 16);
                    if (pos === 'HIGH') return base + 56;
                    return base;
                  })(),
                  left: '50%',
                  transform: 'translateX(-50%)',
                  maxWidth: '88%',
                  textAlign: 'center',
                  pointerEvents: 'none',
                  zIndex: 20,
                  transition: 'bottom 0.16s ease'
                }}
              >
                <span
                  style={{
                    display: 'inline-block',
                    padding: '6px 12px',
                    borderRadius: 6,
                    color: (() => {
                      switch (prefs.subtitleTextColor) {
                        case 'WHITE': return '#FFFFFF';
                        case 'YELLOW': return '#FFEB3B';
                        case 'CYAN': return '#19C6E6';
                        case 'GREEN': return '#69F0AE';
                        default: return activeSubPreset.cssColor;
                      }
                    })(),
                    background: (() => {
                      switch (prefs.subtitleBgOpacity) {
                        case 'NONE': return 'transparent';
                        case 'SEMI': return 'rgba(0, 0, 0, 0.52)';
                        case 'SOLID': return 'rgba(6, 10, 20, 0.92)';
                        default: return activeSubPreset.cssBg;
                      }
                    })(),
                    fontSize: `${prefs.subtitleSizeScale}rem`,
                    fontWeight: prefs.subtitleEdgeStyle === 'BOLD' ? 800 : 600,
                    textShadow: (() => {
                      switch (prefs.subtitleEdgeStyle) {
                        case 'NONE': return 'none';
                        case 'SHADOW': return '0 2px 6px rgba(0,0,0,0.95)';
                        case 'OUTLINE': return '-1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000, 1px 1px 0 #000';
                        default: return '0 1px 3px rgba(0,0,0,0.8)';
                      }
                    })(),
                    lineHeight: 1.4,
                    whiteSpace: 'pre-line'
                  }}
                >
                  {activeCueLines.join('\n')}
                </span>
              </div>
            )}

            {activeSkip && !locked && (
              <button
                className="pill-btn primary"
                style={{
                  position: 'absolute',
                  right: 20,
                  bottom: hudVisible ? 118 : 34,
                  zIndex: 35
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  if (videoRef.current) videoRef.current.currentTime = activeSkip.endTimeSec;
                }}
              >
                Skip {activeSkip.type.toUpperCase()}
              </button>
            )}

            {upNextCountdown !== null && isSeries && !locked && (
              <button
                className="pill-btn active"
                style={{ position: 'absolute', right: 20, top: 68, zIndex: 35 }}
                onClick={(e) => {
                  e.stopPropagation();
                  goEpisodeStep(1);
                }}
              >
                Next Episode in {upNextCountdown}s
              </button>
            )}
          </>
        )}

        {!loading && !errorMsg && !activeDirectUrl && safeEmbed && (
          <>
            <iframe
              key={`${resolution!.embedUrl}-${reloadNonce}`}
              src={resolution!.embedUrl}
              title={media?.title || 'Embedded player'}
              allow="autoplay; fullscreen; encrypted-media; picture-in-picture; screen-wake-lock"
              allowFullScreen
              sandbox={resolveEmbedSandbox(resolution?.embedUrl)}
              referrerPolicy={resolution?.embedUrl?.includes('vidrift.') ? 'strict-origin-when-cross-origin' : 'no-referrer'}
              onError={() => {
                if (!isManualServerPinned && !embedConfirmedRef.current) {
                  advanceToNextServer('Auto failover');
                }
              }}
              style={{
                position: 'absolute',
                inset: 0,
                width: '100%',
                height: '100%',
                display: 'block',
                border: 'none',
                background: '#000'
              }}
            />
            {showNextServerHint && visibleQuickServers.length > 1 && !locked && (
              <div
                style={{
                  position: 'absolute',
                  right: 14,
                  bottom: 14,
                  zIndex: 35,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '6px 10px 6px 14px',
                  borderRadius: 999,
                  background: 'rgba(10, 16, 30, 0.9)',
                  border: '1px solid rgba(25, 198, 230, 0.45)',
                  boxShadow: '0 8px 24px rgba(0,0,0,0.5)'
                }}
              >
                <button
                  type="button"
                  onClick={() => advanceToNextServer('Switched server')}
                  style={{ color: 'var(--accent-cyan)', fontWeight: 700, fontSize: '0.78rem' }}
                >
                  Not loading? Next Server
                </button>
                <button
                  type="button"
                  aria-label="Dismiss server switch hint"
                  onClick={() => setShowNextServerHint(false)}
                  style={{ color: 'var(--text-muted)', fontSize: '0.82rem', padding: '2px 6px' }}
                >
                  x
                </button>
              </div>
            )}
            {seekBadge && (
              <div
                role="status"
                aria-live="polite"
                style={{
                  position: 'absolute',
                  top: 16,
                  left: '50%',
                  transform: 'translateX(-50%)',
                  background: 'rgba(6, 10, 20, 0.88)',
                  border: '1px solid rgba(25, 198, 230, 0.38)',
                  color: '#eef3fb',
                  padding: '8px 16px',
                  borderRadius: 999,
                  fontSize: '0.85rem',
                  fontWeight: 700,
                  zIndex: 35,
                  pointerEvents: 'none',
                  boxShadow: '0 6px 20px rgba(0, 0, 0, 0.55)'
                }}
              >
                {seekBadge}
              </div>
            )}
          </>
        )}
      </div>

      {/* Bottom Transport Scrubber & Cyan Quick Pills matching 13_player_hud_controls.png */}
      {activeDirectUrl && hudVisible && !locked && (
        <div className="player-hud-bottom" onClick={(e) => e.stopPropagation()}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: '0.78rem', fontWeight: 700, minWidth: 44 }}>{formatClock(currentTimeSec)}</span>
            <input
              type="range"
              aria-label="Seek timeline"
              min={0}
              max={durationSec || 100}
              step={0.5}
              value={Math.min(currentTimeSec, durationSec || 100)}
              onChange={(e) => {
                const target = Number(e.target.value);
                if (videoRef.current) {
                  videoRef.current.currentTime = target;
                }
                setCurrentTimeSec(target);
              }}
              style={{ flex: 1, accentColor: '#FF1F2E', cursor: 'pointer' }}
            />
            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', minWidth: 44, textAlign: 'right' }}>
              {formatClock(durationSec)}
            </span>

            <button
              className="pill-btn"
              style={{ padding: '4px 8px', fontSize: '0.72rem' }}
              onClick={() => {
                if (!videoRef.current) return;
                const nextMuted = !isMuted;
                videoRef.current.muted = nextMuted;
                setIsMuted(nextMuted);
              }}
            >
              {isMuted || volume === 0 ? 'Muted' : `Vol ${Math.round(volume * 100)}%`}
            </button>
          </div>

          <div className="player-hud-bottom-controls">
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <button className="circle-icon-btn" style={{ width: 34, height: 34 }} onClick={() => setLocked(true)} aria-label="Lock Screen" title="Lock Screen">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <rect x="5" y="11" width="14" height="10" rx="2" />
                  <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                </svg>
              </button>
              <button className="pill-btn" style={{ padding: '5px 10px', fontSize: '0.75rem' }} onClick={() => setAspectFill((p) => { const n = !p; showOsd(n ? 'Screen: Fill (Zoom)' : 'Screen: Fit (Original)'); return n; })} title="Toggle Screen Fit/Fill (W)">
                {aspectFill ? 'Fill' : 'Fit'}
              </button>
              <button className="pill-btn" style={{ padding: '5px 10px', fontSize: '0.75rem' }} onClick={() => void toggleFullscreen()} title="Fullscreen (F)">
                {cinemaLandscape ? 'Exit Cinema' : 'Fullscreen'}
              </button>
            </div>

            <div className="player-hud-pills-group">
              <button
                className="hud-cyan-pill"
                onClick={() => updatePreferences({ autoSkipIntro: !prefs.autoSkipIntro })}
              >
                Auto Skip {prefs.autoSkipIntro ? 'ON' : 'OFF'}
              </button>
              <button className="hud-cyan-pill" onClick={() => openDrawerTab('QUALITY')}>
                {activeVideoPreset.id === 'OFF' ? '4K' : activeVideoPreset.title}
              </button>
              <button className="hud-cyan-pill" onClick={() => openDrawerTab('AUDIO')}>
                {activeAudioPreset.id === 'OFF' ? 'Audio' : activeAudioPreset.badge}
              </button>
              <button className="hud-cyan-pill" onClick={() => openDrawerTab('SUBTITLES')}>
                {subtitles.length} Subs
              </button>
              <button className="hud-cyan-pill" onClick={() => openDrawerTab('SOURCES')}>
                {resolution?.serverName || 'Sources'}
              </button>
            </div>
          </div>
        </div>
      )}

      <PlayerSettingsModal
        key={settingsTab}
        open={settingsOpen}
        initialTab={settingsTab}
        onClose={() => setSettingsOpen(false)}
        isAnime={isAnime}
        isDub={isDub}
        onToggleDub={(dub) => {
          setIsDub(dub);
          setSelectedServer('');
          setAutoRouteOverride(true);
        }}
        qualities={qualities}
        activeQualityIndex={activeQuality}
        onSelectQuality={(idx) => {
          setActiveQuality(idx);
          if (hlsRef.current) hlsRef.current.currentLevel = idx;
        }}
        playbackSpeed={playbackSpeed}
        onSelectSpeed={(spd) => {
          setPlaybackSpeed(spd);
          if (videoRef.current) videoRef.current.playbackRate = spd;
        }}
        aspectFill={aspectFill}
        onToggleAspectFill={setAspectFill}
        audioTracks={audioTracks}
        activeAudioTrackIndex={activeAudioTrack}
        onSelectAudioTrack={(idx) => {
          setActiveAudioTrack(idx);
          if (hlsRef.current) hlsRef.current.audioTrack = idx;
        }}
        subtitles={subtitles}
        activeSubtitleUrl={activeSubtitleUrl}
        onSelectSubtitle={(sub) => setActiveSubtitleUrl(sub?.url ?? null)}
        mediaTitle={media?.title || details?.title || ''}
        onSearchOnlineSubtitles={async (query, lang) => {
          const defaultTitle = (media?.title || details?.title || '').trim();
          const trimmedQuery = query.trim();
          const isCustomQuery =
            trimmedQuery.length > 0 && trimmedQuery.toLowerCase() !== defaultTitle.toLowerCase();
          const tmdbId = isAniListRoute ? (details?.tmdbId || 0) : numericId;
          const useKnownIds = !isCustomQuery && (tmdbId > 0 || Boolean(media?.imdbId || details?.imdbId));
          const res = await apiClient.searchOnlineSubtitles({
            tmdbId: useKnownIds && tmdbId > 0 ? tmdbId : undefined,
            imdbId: useKnownIds ? (media?.imdbId || details?.imdbId) : undefined,
            mediaType: isSeries ? 'TV' : 'MOVIE',
            season,
            episode,
            query: !useKnownIds && trimmedQuery ? trimmedQuery : undefined,
            lang: lang && lang !== 'all' ? lang : undefined
          });
          if (res.tracks.length > 0) {
            setSubtitles((prev) => {
              const seen = new Set(prev.map((s) => s.url));
              return [...prev, ...res.tracks.filter((t) => !seen.has(t.url))];
            });
            if (activeDirectUrl && !activeSubtitleUrl) {
              setActiveSubtitleUrl(res.tracks[0]!.url);
            }
          }
          return res.tracks;
        }}
        servers={resolution?.availableServers ?? []}
        activeServerName={resolution?.serverName || effectiveServer}
        userPinnedServer={isManualServerPinned}
        playbackMode={resolution?.mode || 'embed'}
        onSelectServer={(name, requireEmbed) => {
          if (!name) setFailedServers([]);
          setSelectedServer(name);
          setAutoRouteOverride(!name);
          setForceEmbed(Boolean(requireEmbed));
          setSettingsOpen(false);
        }}
        onAudioApplied={(mode) => {
          if (videoRef.current) applyWebAudioEnhance(videoRef.current, mode);
        }}
        sessionVideoEnhanceMode={sessionVideoEnhance}
        onSessionVideoEnhanceChange={(mode) => {
          sessionEnhanceExplicitRef.current = true;
          setSessionVideoEnhance(mode);
        }}
      />

      {showShortcutsModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="PC Keyboard Shortcuts" onClick={() => setShowShortcutsModal(false)}>
          <div className="modal-sheet" style={{ maxWidth: 640 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.08rem' }}>PC Player Keyboard Shortcuts</h3>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: 2 }}>
                  Universal desktop controls for playback, volume, and screen size
                </div>
              </div>
              <button className="pill-btn" onClick={() => setShowShortcutsModal(false)}>Close (Esc)</button>
            </div>

            <div className="shortcuts-grid">
              <div>
                <div style={{ fontSize: '0.74rem', fontWeight: 800, color: 'var(--accent-cyan)', letterSpacing: '0.07em', marginBottom: 6 }}>PLAYBACK &amp; SEEK</div>
                <div className="shortcut-row"><span>Play / Pause</span><span style={{ display: 'flex', gap: 4 }}><kbd className="key-cap">Space</kbd><kbd className="key-cap">K</kbd></span></div>
                <div className="shortcut-row"><span>Seek -5s / +5s</span><span style={{ display: 'flex', gap: 4 }}><kbd className="key-cap">Left</kbd><kbd className="key-cap">Right</kbd></span></div>
                <div className="shortcut-row"><span>Seek -10s / +10s</span><span style={{ display: 'flex', gap: 4 }}><kbd className="key-cap">J</kbd><kbd className="key-cap">L</kbd></span></div>
                <div className="shortcut-row"><span>Seek -30s / +30s</span><span><kbd className="key-cap">Shift+Arrow</kbd></span></div>
                <div className="shortcut-row"><span>Jump 0% - 90%</span><span><kbd className="key-cap">0 - 9</kbd></span></div>
                <div className="shortcut-row"><span>Playback Speed</span><span style={{ display: 'flex', gap: 4 }}><kbd className="key-cap">&lt; / [</kbd><kbd className="key-cap">&gt; / ]</kbd></span></div>
                <div className="shortcut-row"><span>Next / Prev Episode</span><span style={{ display: 'flex', gap: 4 }}><kbd className="key-cap">N</kbd><kbd className="key-cap">P</kbd></span></div>
              </div>

              <div>
                <div style={{ fontSize: '0.74rem', fontWeight: 800, color: 'var(--accent-cyan)', letterSpacing: '0.07em', marginBottom: 6 }}>VOLUME &amp; SCREEN SIZE</div>
                <div className="shortcut-row"><span>Volume +5% / -5%</span><span style={{ display: 'flex', gap: 4 }}><kbd className="key-cap">Up</kbd><kbd className="key-cap">Down</kbd></span></div>
                <div className="shortcut-row"><span>Mute / Unmute</span><span><kbd className="key-cap">M</kbd></span></div>
                <div className="shortcut-row"><span>Fullscreen</span><span><kbd className="key-cap">F</kbd></span></div>
                <div className="shortcut-row"><span>Theater Mode</span><span><kbd className="key-cap">T</kbd></span></div>
                <div className="shortcut-row"><span>Screen Fit / Fill Crop</span><span style={{ display: 'flex', gap: 4 }}><kbd className="key-cap">W</kbd><kbd className="key-cap">Z</kbd></span></div>
                <div className="shortcut-row"><span>Picture-in-Picture</span><span><kbd className="key-cap">I</kbd></span></div>
                <div className="shortcut-row"><span>Subtitles / 4K Enhance</span><span style={{ display: 'flex', gap: 4 }}><kbd className="key-cap">C</kbd><kbd className="key-cap">V</kbd></span></div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
