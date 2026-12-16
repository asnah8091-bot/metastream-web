import { AUDIO_ENHANCE_PRESETS, type AudioEnhancePresetId } from '@metaserch/shared';

interface AudioNodeGraph {
  ctx: AudioContext;
  eq: BiquadFilterNode;
  comp: DynamicsCompressorNode;
  gain: GainNode;
}

const ELEMENT_GRAPH_CACHE = new WeakMap<HTMLVideoElement, AudioNodeGraph>();
let sharedAudioContext: AudioContext | null = null;
const gestureListeners = new WeakMap<AudioContext, boolean>();

function scheduleGestureResume(ctx: AudioContext): void {
  if (gestureListeners.get(ctx)) return;
  gestureListeners.set(ctx, true);
  const cleanup = () => {
    document.removeEventListener('touchend', unlock, true);
    document.removeEventListener('click', unlock, true);
    document.removeEventListener('keydown', unlock, true);
    gestureListeners.delete(ctx);
  };
  const unlock = () => {
    void ctx.resume().finally(() => {
      if (ctx.state === 'running') {
        cleanup();
      }
    });
  };
  document.addEventListener('touchend', unlock, { capture: true, passive: true });
  document.addEventListener('click', unlock, { capture: true, passive: true });
  document.addEventListener('keydown', unlock, { capture: true });
}

export function isWebAudioSourceSafe(video: HTMLVideoElement): boolean {
  const src = (video.currentSrc || video.src || '').trim();
  if (!src) return false;
  if (src.startsWith('blob:') || src.startsWith('/')) return true;
  try {
    const srcOrigin = new URL(src, window.location.href).origin;
    if (srcOrigin === window.location.origin) return true;
    return video.crossOrigin === 'anonymous' || video.crossOrigin === 'use-credentials';
  } catch {
    return false;
  }
}

export function applyWebAudioEnhance(
  video: HTMLVideoElement,
  presetId: AudioEnhancePresetId
): boolean {
  const nav = navigator as Navigator & { audioSession?: { type: string } };
  try {
    if (nav.audioSession) {
      nav.audioSession.type = 'playback';
    }
  } catch {
    // Supported only on iOS Safari 17+
  }

  const preset = AUDIO_ENHANCE_PRESETS.find((p) => p.id === presetId) ?? AUDIO_ENHANCE_PRESETS[0]!;
  if (!isWebAudioSourceSafe(video)) return false;

  const existing = ELEMENT_GRAPH_CACHE.get(video);
  if (!existing && preset.isOff) {
    return true;
  }

  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;

    let graph = existing;
    if (!graph) {
      const ctx = sharedAudioContext ?? new AudioCtx();
      sharedAudioContext = ctx;
      const source = ctx.createMediaElementSource(video);
      const eq = ctx.createBiquadFilter();
      const comp = ctx.createDynamicsCompressor();
      const gain = ctx.createGain();
      source.connect(eq);
      eq.connect(comp);
      comp.connect(gain);
      gain.connect(ctx.destination);
      graph = { ctx, eq, comp, gain };
      ELEMENT_GRAPH_CACHE.set(video, graph);
    }

    if (graph.ctx.state === 'suspended') {
      void graph.ctx.resume().catch(() => undefined);
      scheduleGestureResume(graph.ctx);
    }

    graph.eq.type = preset.eqType;
    graph.eq.frequency.value = preset.eqFreqHz;
    graph.eq.gain.value = preset.isOff ? 0 : preset.eqGainDb;
    graph.comp.threshold.value = preset.isOff ? 0 : -18;
    graph.comp.ratio.value = preset.isOff ? 1 : 2.8;
    graph.gain.gain.value = preset.isOff ? 1.0 : preset.gainVal;
    return true;
  } catch {
    return false;
  }
}
