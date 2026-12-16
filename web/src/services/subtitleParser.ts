import type { SkipInterval } from '@metaserch/shared';

export interface ParsedVttCue {
  startSec: number;
  endSec: number;
  text: string;
}

function parseTimestampSec(raw: string): number | null {
  const clean = raw.trim().split(/\s+/)[0] ?? '';
  const parts = clean.replace(',', '.').split(':');
  if (parts.length === 2) {
    const m = Number(parts[0]);
    const s = Number(parts[1]);
    return Number.isFinite(m) && Number.isFinite(s) ? m * 60 + s : null;
  }
  if (parts.length === 3) {
    const h = Number(parts[0]);
    const m = Number(parts[1]);
    const s = Number(parts[2]);
    return Number.isFinite(h) && Number.isFinite(m) && Number.isFinite(s)
      ? h * 3600 + m * 60 + s
      : null;
  }
  return null;
}

export function parseVttCues(rawVtt: string): ParsedVttCue[] {
  const blocks = rawVtt
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split(/\n{2,}/);

  const cues: ParsedVttCue[] = [];
  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) continue;
    if (/^(WEBVTT|NOTE|STYLE|REGION)\b/i.test(lines[0]!)) continue;

    const timingIdx = lines.findIndex((l) => l.includes('-->'));
    if (timingIdx < 0) continue;

    const [startRaw, endRaw] = lines[timingIdx]!.split('-->');
    if (!startRaw || !endRaw) continue;
    const startSec = parseTimestampSec(startRaw);
    const endSec = parseTimestampSec(endRaw);
    if (startSec === null || endSec === null || endSec <= startSec) continue;

    const text = lines
      .slice(timingIdx + 1)
      .join('\n')
      .replace(/<\/?[^>]+>/g, '')
      .trim();

    if (text) {
      cues.push({ startSec, endSec, text });
    }
  }
  return cues;
}

export function selectActiveCueTexts(
  cues: ParsedVttCue[],
  currentMediaSec: number,
  offsetMs: number
): string[] {
  const shiftedSec = currentMediaSec + offsetMs / 1000;
  return cues
    .filter((c) => shiftedSec >= c.startSec && shiftedSec <= c.endSec)
    .map((c) => c.text);
}

export function findActiveSkipInterval(
  intervals: SkipInterval[],
  currentSec: number
): SkipInterval | null {
  for (const interval of intervals) {
    if (currentSec >= interval.startTimeSec && currentSec < interval.endTimeSec - 0.5) {
      return interval;
    }
  }
  return null;
}
