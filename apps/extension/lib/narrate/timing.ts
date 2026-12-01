import { type CuePriority, countWords, GAP_PADDING_SECONDS, WORDS_PER_SECOND } from "@btl/core";

/** What the narrator needs from a description cue (`DescriptionCue` fits). */
export interface NarrationCue {
  gapId: string;
  start: number;
  end: number;
  text: string;
  priority: CuePriority;
  source?: "cache" | "live";
}

export interface PlaybackInput {
  /** Media time, seconds. */
  time: number;
  playbackRate: number;
  /** Speech rate multiplier (1.0–1.4). */
  rate: number;
  /** Something is being spoken right now. */
  busy: boolean;
  /** Measured ÷ estimated speech time for this voice (≥ 1); see `Narrator.speechFactor`. */
  speechFactor?: number;
}

export type SkipOutcome = "skipped-late" | "skipped-overlap" | "skipped-rate";
export type PlannerDecision<C> = { cue: C; action: "speak" } | { cue: C; action: SkipOutcome };

/** Above this playback rate, `helpful` cues are skipped: the gaps go by too fast for extras. */
export const HELPFUL_MAX_PLAYBACK_RATE = 1.5;
/** After a seek, a cue that started at most this long before the new position is still pending. */
export const SEEK_TOLERANCE_SECONDS = 0.35;

/** Characters per second of a TTS voice at rate 1 (measured: Windows' default voice ≈ 14–16). */
export const CHARS_PER_SECOND = 15;
/** Pauses a voice makes inside a cue: after a sentence, a colon ("Text:"), a comma. */
const SENTENCE_PAUSE_S = 0.5;
const COLON_PAUSE_S = 1;
const COMMA_PAUSE_S = 0.25;

const count = (text: string, pattern: RegExp) => text.match(pattern)?.length ?? 0;

/**
 * Estimated speaking time: the word rule the gaps were budgeted with (2.5 words/s × `rate`), or a
 * character-and-pause estimate when that is longer. Long words, numbers, on-screen "Text:" and
 * several sentences take a real voice noticeably longer than their word count suggests.
 */
export function speechSeconds(text: string, rate: number): number {
  const byWords = countWords(text) / WORDS_PER_SECOND;
  const body = text.trim();
  const inner = body.replace(/[.!?…]+["')\]]*$/, "");
  const byShape =
    body.length / CHARS_PER_SECOND +
    count(inner, /[.!?;]+(?=\s)/g) * SENTENCE_PAUSE_S +
    count(inner, /:(?=\s)/g) * COLON_PAUSE_S +
    count(inner, /,(?=\s)/g) * COMMA_PAUSE_S;
  return Math.max(byWords, byShape) / rate;
}

/**
 * Wall-clock seconds from `time` until dialogue resumes after the cue's gap. Gaps already end
 * `GAP_PADDING_SECONDS` before the next caption, so that margin counts too.
 */
export function availableSeconds(cue: NarrationCue, time: number, playbackRate: number): number {
  return Math.max(0, cue.end + GAP_PADDING_SECONDS - time) / playbackRate;
}

/** Whether the cue, started at `time`, ends before the dialogue after its gap. */
export function fitsRemaining(
  cue: NarrationCue,
  time: number,
  {
    rate,
    playbackRate,
    speechFactor = 1,
  }: Pick<PlaybackInput, "rate" | "playbackRate" | "speechFactor">,
): boolean {
  const seconds = speechSeconds(cue.text, rate) * speechFactor;
  return seconds <= availableSeconds(cue, time, playbackRate) + 1e-6;
}

/**
 * Decides when to speak each description cue as playback advances. Pure: feed it the cue list,
 * seeks and a tick per frame or timer.
 *
 * - A cue is spoken when playback reaches its gap, if its estimated speech fits before the
 *   dialogue resumes (late arrivals and high playback rates make that fail: `skipped-late`).
 * - One utterance at a time: a cue due while something is spoken waits; if it no longer fits
 *   once the speech ends, it is `skipped-overlap`.
 * - Above 1.5× playback, `helpful` cues are `skipped-rate`.
 * - Each cue is handled once. Seeking back before a cue makes it pending again; cues passed by a
 *   seek (or loaded from the shared cache after their gap ended) are dropped silently.
 */
export class NarrationPlanner<C extends NarrationCue = NarrationCue> {
  private cues: C[] = [];
  private readonly known = new Set<string>();
  private readonly handled = new Set<string>();
  /** Arrived after its gap had started. */
  private readonly late = new Set<string>();
  /** Was due while something else was being spoken. */
  private readonly deferred = new Set<string>();
  private lastTime: number | null = null;

  /** Forgets everything (new video). */
  reset(): void {
    this.cues = [];
    this.known.clear();
    this.handled.clear();
    this.late.clear();
    this.deferred.clear();
    this.lastTime = null;
  }

  /**
   * Replaces the cue list. `time` is the current main-video position (null during an ad or
   * before playback), used to tell cues that arrived after their gap started.
   */
  setCues(cues: readonly C[], time: number | null): void {
    this.cues = [...cues].sort((a, b) => a.start - b.start);
    for (const cue of this.cues) {
      if (this.known.has(cue.gapId)) continue;
      this.known.add(cue.gapId);
      // A live cue for a gap that already ended was simply too late; a cached one is history.
      if (time !== null && time >= cue.start && (time < cue.end || cue.source === "live")) {
        this.late.add(cue.gapId);
      }
    }
  }

  /** Repositions after a seek or a resync (ad ended, narration re-enabled). */
  seek(time: number): void {
    for (const cue of this.cues) {
      if (cue.start >= time - SEEK_TOLERANCE_SECONDS) this.handled.delete(cue.gapId);
      this.late.delete(cue.gapId);
      this.deferred.delete(cue.gapId);
    }
    this.lastTime = time;
  }

  isHandled(gapId: string): boolean {
    return this.handled.has(gapId);
  }

  /** Media seconds until the next unhandled cue starts, or null. */
  nextStartIn(time: number): number | null {
    for (const cue of this.cues) {
      if (!this.handled.has(cue.gapId) && cue.start > time) return cue.start - time;
    }
    return null;
  }

  /** Returns what to do now: at most one `speak`, plus any skips to log. */
  tick(input: PlaybackInput): PlannerDecision<C>[] {
    const { time } = input;
    if (this.lastTime !== null && time < this.lastTime - 0.05) this.seek(time);
    const previous = this.lastTime ?? time;
    this.lastTime = time;

    const out: PlannerDecision<C>[] = [];
    let busy = input.busy;
    for (const cue of this.cues) {
      if (cue.start > time) break;
      const id = cue.gapId;
      if (this.handled.has(id)) continue;
      // Reached by playing into it (not by a seek), or arrived while its gap was running.
      const reached = previous < cue.start || this.late.has(id);
      const deferred = this.deferred.has(id);
      const skip = (action: SkipOutcome) => {
        this.handled.add(id);
        if (reached || deferred) out.push({ cue, action });
      };

      if (time >= cue.end) {
        skip(deferred ? "skipped-overlap" : "skipped-late");
      } else if (input.playbackRate > HELPFUL_MAX_PLAYBACK_RATE && cue.priority === "helpful") {
        skip("skipped-rate");
      } else if (busy) {
        this.deferred.add(id);
      } else if (fitsRemaining(cue, time, input)) {
        this.handled.add(id);
        out.push({ cue, action: "speak" });
        busy = true;
      } else {
        skip(deferred ? "skipped-overlap" : "skipped-late");
      }
    }
    return out;
  }
}
