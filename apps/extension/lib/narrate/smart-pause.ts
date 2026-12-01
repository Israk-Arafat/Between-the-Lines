import {
  type CaptionCue,
  type ChangeKind,
  type Gap,
  isNonSpeech,
  MAX_WORD_SECONDS,
  type Pause,
} from "@btl/core";
import type { SmartPauseMode } from "./settings.ts";

/** What makes a change worth a pause in each smart pause mode. Times are media seconds. */
export interface SmartPauseRules {
  kinds: readonly ChangeKind[];
  /** A cut counts only from this score vs the last keyframe (1 = cut-sized, not a similar shot). */
  minCutScore: number;
  /** Drift (gradual change) counts only from this score (1 = cut-sized). */
  minDriftScore: number;
  /** A gap of ≥ 2 s starting within this many seconds narrates the change instead. */
  lookaheadSeconds: number;
  /** At most one pause per this many seconds, so the video doesn't stutter. */
  minIntervalSeconds: number;
  /** At most one pause check (a describe call) per this many seconds, even when the answer was no. */
  checkIntervalSeconds: number;
}

export const SMART_PAUSE_RULES: Readonly<Record<Exclude<SmartPauseMode, "off">, SmartPauseRules>> =
  {
    essential: {
      kinds: ["cut"],
      minCutScore: 1,
      minDriftScore: Number.POSITIVE_INFINITY,
      lookaheadSeconds: 10,
      minIntervalSeconds: 20,
      checkIntervalSeconds: 10,
    },
    // Slides and code often change gradually (typing, builds, scrolling): sizeable drift counts.
    learning: {
      kinds: ["cut", "drift"],
      minCutScore: 0,
      minDriftScore: 0.6,
      lookaheadSeconds: 8,
      minIntervalSeconds: 10,
      checkIntervalSeconds: 6,
    },
  };

/** Default lookahead for {@link upcomingGap}; each mode sets its own in `SMART_PAUSE_RULES`. */
export const PAUSE_LOOKAHEAD_SECONDS = 8;
export const PAUSE_MIN_GAP_SECONDS = 2;
/** A change older than this is no longer worth stopping the video for. */
export const MAX_CHANGE_AGE_SECONDS = 15;
/** Lines that run longer than this are paused at the next word boundary instead of their end. */
export const MAX_LINE_WAIT_SECONDS = 6;
/** Fire this early so tick and pause latency land on the boundary, not in the next word. */
export const BOUNDARY_LEAD_SECONDS = 0.05;

/** A gap the normal pipeline can narrate in: ≥ 2 s left, starting within the next `lookahead` s. */
export function upcomingGap(
  gaps: readonly Gap[],
  time: number,
  lookahead = PAUSE_LOOKAHEAD_SECONDS,
  minSeconds = PAUSE_MIN_GAP_SECONDS,
): Gap | undefined {
  return gaps.find(
    (g) => g.start <= time + lookahead && g.end - Math.max(g.start, time) >= minSeconds,
  );
}

/**
 * When a caption line's speech ends: its last word (assumed ≤ 0.8 s long, as in gap planning), its
 * end time, or where the next line starts, whichever is first.
 */
export function lineSpeechEnd(cue: CaptionCue, nextStart = Number.POSITIVE_INFINITY): number {
  let end = cue.end;
  let lastStart = cue.start;
  if (cue.words?.length) {
    lastStart = Math.max(...cue.words.map((w) => w.start));
    end = Math.min(end, lastStart + MAX_WORD_SECONDS);
  }
  if (nextStart > lastStart) end = Math.min(end, nextStart);
  return end;
}

/**
 * Where to pause so no word is cut: the end of the caption line being spoken at `time` (the
 * earliest, if lines overlap), or `time` itself between lines. A line ending more than
 * `maxWait` away is paused at its next word start instead, when word timings exist.
 */
export function pauseBoundary(
  captions: readonly CaptionCue[],
  time: number,
  maxWait = MAX_LINE_WAIT_SECONDS,
): number {
  const lines = captions
    .filter((c) => c.end > c.start && !isNonSpeech(c.text))
    .sort((a, b) => a.start - b.start);
  let boundary = Number.POSITIVE_INFINITY;
  const current: CaptionCue[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] as CaptionCue;
    if (line.start > time) break;
    const end = lineSpeechEnd(line, lines[i + 1]?.start);
    if (end > time) {
      boundary = Math.min(boundary, end);
      current.push(line);
    }
  }
  if (!Number.isFinite(boundary)) return time;
  if (boundary - time <= maxWait) return boundary;
  const nextWord = current
    .flatMap((line) => line.words ?? [])
    .map((w) => w.start)
    .filter((start) => start > time)
    .sort((a, b) => a - b)[0];
  return nextWord ?? boundary;
}

/** A dedicated describe call asking the model whether this change needs a pause. */
export interface PauseCheck {
  id: number;
  changeTime: number;
  kind: ChangeKind;
}

/** A pause to make now: stop the video and say `text`. */
export interface DuePause {
  id: number;
  changeTime: number;
  text: string;
  /** The boundary it waited for. */
  at: number;
  /** `check`: a dedicated pause check; `describe`: the `pause` output of a regular call. */
  source: "check" | "describe";
}

export type PauseCandidate =
  | { status: "checking"; id: number; changeTime: number }
  | ({ status: "ready" } & DuePause);

export interface ChangeInput {
  time: number;
  kind: ChangeKind;
  score: number;
}

/**
 * Decides when smart pause stops the video. Pure: feed it keyframe changes, the model's answers,
 * narration starts and ticks.
 *
 * 1. A qualifying change (a cut-sized `cut` in essential mode; in learning mode any `cut` and
 *    sizeable `drift`) with no gap of ≥ 2 s in the next 10 s (8 s in learning) asks for a pause
 *    check, unless one was made or a pause happened recently.
 * 2. When the model says a pause is needed (from the check, or from a regular describe call's
 *    `pause` output), the pause waits for the end of the current caption line.
 * 3. It is dropped if narration starts after the change, the change gets older than 15 s, the
 *    user seeks, or the mode is turned off. One candidate at a time.
 */
export class SmartPauseTrigger {
  private mode: SmartPauseMode = "off";
  private current: PauseCandidate | null = null;
  private lastPause = Number.NEGATIVE_INFINITY;
  private lastCheck = Number.NEGATIVE_INFINITY;
  private narratedAt = Number.NEGATIVE_INFINITY;
  private nextId = 1;

  get candidate(): Readonly<PauseCandidate> | null {
    return this.current;
  }

  setMode(mode: SmartPauseMode): void {
    this.mode = mode;
    if (mode === "off") this.current = null;
  }

  /** New video: forgets everything. */
  reset(): void {
    this.current = null;
    this.lastPause = Number.NEGATIVE_INFINITY;
    this.lastCheck = Number.NEGATIVE_INFINITY;
    this.narratedAt = Number.NEGATIVE_INFINITY;
  }

  /** A seek makes any candidate stale. Rate limits compare distances, so they survive it. */
  seek(): void {
    this.current = null;
    this.narratedAt = Number.NEGATIVE_INFINITY;
  }

  /** A description started playing at media `time` (in-gap narration, not a repeat). */
  noteNarrated(time: number): void {
    this.narratedAt = Math.max(this.narratedAt, time);
  }

  /** A new keyframe. Returns the pause check to send, or null. */
  onChange(change: ChangeInput, gaps: readonly Gap[]): PauseCheck | null {
    const rules = this.rules();
    if (!rules || this.current) return null;
    if (!rules.kinds.includes(change.kind)) return null;
    if (change.kind === "cut" && change.score < rules.minCutScore) return null;
    if (change.kind === "drift" && change.score < rules.minDriftScore) return null;
    if (this.limited(change.time, rules)) return null;
    if (Math.abs(change.time - this.lastCheck) < rules.checkIntervalSeconds) return null;
    if (upcomingGap(gaps, change.time, rules.lookaheadSeconds)) return null;
    const id = this.nextId++;
    this.current = { status: "checking", id, changeTime: change.time };
    this.lastCheck = change.time;
    return { id, changeTime: change.time, kind: change.kind };
  }

  /**
   * The model's answer to a pause check (null if the call failed). Returns true when a pause is
   * now waiting for its boundary.
   */
  onCheckResult(
    id: number,
    pause: Pause | null,
    time: number,
    captions: readonly CaptionCue[],
  ): boolean {
    const c = this.current;
    if (c?.status !== "checking" || c.id !== id) return false;
    this.current = null;
    if (!pause?.needed || !pause.text.trim()) return false;
    return this.ready(c.id, c.changeTime, pause.text, time, captions, "check");
  }

  /**
   * A pause the model asked for in a regular describe call; `frameTime` is its keyframe's time.
   * Ignored when a gap of ≥ 2 s follows that keyframe within the mode's lookahead: the gap can
   * narrate it.
   */
  onDescribePause(
    pause: Pause,
    frameTime: number,
    time: number,
    captions: readonly CaptionCue[],
    gaps: readonly Gap[],
  ): boolean {
    const rules = this.rules();
    if (!rules || !pause.needed || !pause.text.trim()) return false;
    if (this.current?.status === "ready" || this.limited(time, rules)) return false;
    if (upcomingGap(gaps, frameTime, rules.lookaheadSeconds)) return false;
    // Supersedes a check in flight: its answer will be ignored.
    this.current = null;
    return this.ready(this.nextId++, frameTime, pause.text, time, captions, "describe");
  }

  /** Media seconds until the waiting pause is due, or null. */
  dueIn(time: number): number | null {
    const c = this.current;
    return c?.status === "ready" ? Math.max(0, c.at - BOUNDARY_LEAD_SECONDS - time) : null;
  }

  /**
   * Call every tick while playing. Returns the pause to make now, or null. While `busy` (something
   * is being spoken) a due pause waits.
   */
  tick(time: number, busy = false): DuePause | null {
    const c = this.current;
    if (!c) return null;
    if (this.stale(c.changeTime, time)) {
      this.current = null;
      return null;
    }
    if (c.status !== "ready" || busy || time < c.at - BOUNDARY_LEAD_SECONDS) return null;
    this.current = null;
    this.lastPause = time;
    const { status: _, ...due } = c;
    return due;
  }

  private ready(
    id: number,
    changeTime: number,
    text: string,
    time: number,
    captions: readonly CaptionCue[],
    source: DuePause["source"],
  ): boolean {
    if (this.stale(changeTime, time)) return false;
    const at = pauseBoundary(captions, time);
    this.current = { status: "ready", id, changeTime, text: text.trim(), at, source };
    return true;
  }

  private stale(changeTime: number, time: number): boolean {
    return time - changeTime > MAX_CHANGE_AGE_SECONDS || this.narratedAt >= changeTime;
  }

  private limited(time: number, rules: SmartPauseRules): boolean {
    return Math.abs(time - this.lastPause) < rules.minIntervalSeconds;
  }

  private rules(): SmartPauseRules | null {
    return this.mode === "off" ? null : SMART_PAUSE_RULES[this.mode];
  }
}
