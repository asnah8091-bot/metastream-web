// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  computeAspectPreservedRenderSize,
  computeEnhanceUniforms,
  getCssFallbackFilter,
  shouldBypassUpscale
} from './videoEnhanceGl';
import {
  isHlsStreamDrmProtected,
  parseM3u8Segments
} from './offlineStorage';
import {
  findActiveSkipInterval,
  parseVttCues,
  selectActiveCueTexts
} from './subtitleParser';

describe('player 4K enhance, subtitles, skip intervals, and offline parser', () => {
  it('computes WebGL2 uniform weights and bypasses upscaling when source >= display', () => {
    const glow = computeEnhanceUniforms('FOUR_K_GLOW', 72, 58, 60);
    expect(glow.enabled).toBe(true);
    expect(glow.sharpness).toBeCloseTo(0.72, 2);
    expect(glow.bloomIntensity).toBeCloseTo(0.58, 2);
    expect(glow.contrastGain).toBeCloseTo(0.60, 2);

    const off = computeEnhanceUniforms('OFF', 0, 0, 0);
    expect(off.enabled).toBe(false);
    expect(getCssFallbackFilter('OFF')).toBe('none');
    expect(getCssFallbackFilter('FOUR_K_GLOW')).toContain('contrast(');

    expect(shouldBypassUpscale(1920, 1080, 1280, 720)).toBe(true);
    expect(shouldBypassUpscale(1280, 720, 1920, 1080)).toBe(false);
    const portraitScaled = computeAspectPreservedRenderSize(1920, 1080, 780, 1398);
    expect(portraitScaled).toEqual({ width: 780, height: 439 });
  });

  it('parses VTT cues accurately and applies millisecond sync offset', () => {
    const vtt = [
      'WEBVTT',
      '',
      '00:00:02.000 --> 00:00:05.000',
      'First line',
      '',
      '00:00:06.500 --> 00:00:09.000',
      '<b>Second</b> line'
    ].join('\n');

    const cues = parseVttCues(vtt);
    expect(cues).toHaveLength(2);
    expect(selectActiveCueTexts(cues, 3.0, 0)).toEqual(['First line']);
    // Shift subtitles earlier by -2000ms -> cue 1 now appears at 4.0..7.0? Wait: display = mediaTime + offset
    // With -4000ms offset, at 6.5s it reads subtitle time 2.5s (First line)
    expect(selectActiveCueTexts(cues, 6.5, -4000)).toEqual(['First line']);
    expect(selectActiveCueTexts(cues, 7.0, 0)).toEqual(['Second line']);
  });

  it('detects active skip interval at playback position', () => {
    const hit = findActiveSkipInterval(
      [
        { type: 'op', startTimeSec: 10, endTimeSec: 95 },
        { type: 'ed', startTimeSec: 1320, endTimeSec: 1410 }
      ],
      45
    );
    expect(hit?.type).toBe('op');
    expect(findActiveSkipInterval([{ type: 'op', startTimeSec: 10, endTimeSec: 95 }], 120)).toBeNull();
  });

  it('detects DRM-encrypted HLS playlists and extracts relative media segment URLs', () => {
    const drmPlaylist = [
      '#EXTM3U',
      '#EXT-X-KEY:METHOD=SAMPLE-AES,KEYFORMAT="com.widevine",URI="license"',
      'seg1.ts'
    ].join('\n');
    expect(isHlsStreamDrmProtected(drmPlaylist)).toBe(true);

    const clearPlaylist = [
      '#EXTM3U',
      '#EXTINF:6.0,',
      'seg-0.ts',
      '#EXTINF:6.0,',
      'https://cdn.example.com/hls/seg-1.ts'
    ].join('\n');
    expect(isHlsStreamDrmProtected(clearPlaylist)).toBe(false);
    const segments = parseM3u8Segments(clearPlaylist, 'https://cdn.example.com/hls/index.m3u8');
    expect(segments).toEqual([
      'https://cdn.example.com/hls/seg-0.ts',
      'https://cdn.example.com/hls/seg-1.ts'
    ]);
  });
});
