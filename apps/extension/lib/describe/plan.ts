/**
 * Pure planning helpers for live describing. The chunking and context helpers mirror
 * `scripts/lib/plan.ts` (the offline batch pipeline) so live and batch tracks are built the same
 * way: long silences are split into ≤ 12 s pieces with `g<startMs>` ids, calls carry ≤ 4 gaps,
 * captions give ±context, and the last 5 cue texts are carried forward.
 */
import {
  type CaptionCue,
  type Gap,
  type KeyframeRef,
  selectKeyframesForGap,
  wordBudget,
} from "@btl/core";

/** Wall-clock seconds before a gap starts that its describe request goes out (Ember ≈ 1.5–2.5 s). */
export const LEAD_SECONDS = 4;
/** Later gaps that start within this many media seconds of the first one join the same call. */
export const CHUNK_WINDOW_SECONDS = 6;
/** Same as batch's `DEFAULT_PACK.maxGaps`: keeps output well inside 700 tokens. */
export const MAX_GAPS_PER_CALL = 4;
/** Live calls send at most 4 keyframes (plan 5.4). */
export const MAX_LIVE_FRAMES = 4;
/** A gap with less than this much time left is not worth requesting any more. */
export const MIN_SPEAKABLE_SECONDS = 1.5;
/** Captions this far before the first frame and after the last gap give the model context. */
export const CAPTION_LOOKBACK_S = 20;
export const CAPTION_LOOKAHEAD_S = 10;

export interface SplitOptions {
  /** Pieces longer than this are split. */
  maxSeconds: number;
  /** No piece is shorter than this. Must be at most half of `maxSeconds`. */
  minSeconds: number;
}

export const DEFAULT_SPLIT: SplitOptions = { maxSeconds: 12, minSeconds: 4 };

const CUT_LEAD_SECONDS = 0.01;

/**
 * Same as batch's `splitLongGaps`. Live mode passes no cut times (future cuts are unknown), so the
 * pieces are even and their ids stay stable across re-plans and seeks.
 */
export function splitLongGaps(
  gaps: readonly Gap[],
  cutTimes: readonly number[] = [],
  options: SplitOptions = DEFAULT_SPLIT,
): Gap[] {
  const { maxSeconds, minSeconds } = options;
  return gaps.flatMap((gap) => {
    if (gap.end - gap.start <= maxSeconds) return [gap];
    const bounds = [gap.start];
    let cursor = gap.start;
    while (gap.end - cursor > maxSeconds) {
      const lo = cursor + minSeconds;
      const hi = Math.min(cursor + maxSeconds, gap.end - minSeconds);
      const target = cursor + maxSeconds * 0.75;
      const atCut = cutTimes
        .map((t) => t - CUT_LEAD_SECONDS)
        .filter((t) => t >= lo && t <= hi)
        .sort((a, b) => Math.abs(a - target) - Math.abs(b - target))[0];
      const pieces = Math.ceil((gap.end - cursor) / maxSeconds);
      cursor = round3(atCut ?? cursor + (gap.end - cursor) / pieces);
      bounds.push(cursor);
    }
    bounds.push(gap.end);
    return bounds.slice(0, -1).map((start, i) => {
      const end = bounds[i + 1] ?? gap.end;
      return {
        id: `g${Math.round(start * 1000)}`,
        start,
        end,
        maxWords: Math.min(gap.maxWords, wordBudget(end - start)),
      };
    });
  });
}

export const CAPTION_CONTEXT_CHARS = 2000;

/** Dialogue around a call's gaps as `[m:ss] line` rows, dropping the oldest to fit 2,000 chars. */
export function captionContext(
  cues: readonly CaptionCue[],
  from: number,
  to: number,
  maxChars = CAPTION_CONTEXT_CHARS,
): string {
  const lines = cues
    .filter((c) => c.end >= from && c.start <= to && c.text.trim())
    .map((c) => `[${clock(c.start)}] ${c.text.replace(/\s+/g, " ").trim()}`);
  while (lines.length > 0 && lines.join("\n").length > maxChars) lines.shift();
  return lines.join("\n");
}

/** Keeps the last 5 cue texts (oldest first, 300 chars each) for `recentCues`. */
export function pushRecentCues(recent: readonly string[], texts: readonly string[]): string[] {
  return [...recent, ...texts.map((t) => t.slice(0, 300))].slice(-5);
}

export interface NextCallInput<T extends KeyframeRef> {
  /** Planned (already split) gaps, any order. */
  gaps: readonly Gap[];
  /** Keyframes seen so far at the current position, any order. */
  keyframes: readonly T[];
  /** Media time, seconds. */
  currentTime: number;
  playbackRate: number;
  /** Gaps that are described, cached or given up on. */
  isDone: (gap: Gap) => boolean;
  /** Gaps with a request in flight. */
  pending: ReadonlySet<string>;
  /** Keyframes at or before this media time were already sent (or passed over). */
  since: number;
}

export interface PlannedCall<T extends KeyframeRef> {
  gaps: Gap[];
  keyframes: T[];
}

/** Media seconds of lead: Ember's wall-clock latency covers more video at higher speeds. */
export function leadMediaSeconds(playbackRate: number, leadSeconds = LEAD_SECONDS): number {
  const rate = Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1;
  return leadSeconds * Math.max(rate, 0.25);
}

/** Gaps still worth requesting: not done, not in flight, with ≥ 1.5 s left to speak in. */
export function openGaps(
  gaps: readonly Gap[],
  currentTime: number,
  isDone: (gap: Gap) => boolean,
  pending: ReadonlySet<string>,
): Gap[] {
  return gaps
    .filter(
      (g) =>
        !pending.has(g.id) &&
        !isDone(g) &&
        g.maxWords > 0 &&
        g.end - Math.max(g.start, currentTime) >= MIN_SPEAKABLE_SECONDS,
    )
    .sort((a, b) => a.start - b.start);
}

/**
 * The describe call to make now, or null. It fires once the next open gap is within the lead
 * time, and takes that gap plus any open gaps starting within `CHUNK_WINDOW_SECONDS` of it (≤ 4).
 * Frames are core's `selectKeyframesForGap` for that span since the last described point; when
 * nothing changed on screen there is nothing new to say, so no call is made.
 */
export function nextDescribeCall<T extends KeyframeRef>(
  input: NextCallInput<T>,
): PlannedCall<T> | null {
  const { currentTime, since } = input;
  const open = openGaps(input.gaps, currentTime, input.isDone, input.pending);
  const first = open[0];
  if (!first || first.start - currentTime > leadMediaSeconds(input.playbackRate)) return null;

  const gaps = open
    .filter((g) => g.start <= first.start + CHUNK_WINDOW_SECONDS)
    .slice(0, MAX_GAPS_PER_CALL);
  const span = { start: first.start, end: gaps.at(-1)?.end ?? first.end };
  const visible = input.keyframes.filter((k) => k.timestamp <= currentTime);
  const keyframes = selectKeyframesForGap(visible, span, { since, max: MAX_LIVE_FRAMES });
  if (keyframes.length === 0) return null;
  return { gaps, keyframes };
}

function clock(seconds: number): string {
  const s = Math.floor(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}
