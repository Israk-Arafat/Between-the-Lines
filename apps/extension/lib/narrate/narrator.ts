import { GAP_PADDING_SECONDS } from "@btl/core";
import type { Ducker } from "./ducker.ts";
import { availableSeconds, type NarrationCue, type SkipOutcome, speechSeconds } from "./timing.ts";

export type NarrationOutput = "tts" | "screen-reader";
export type NarrationOutcome = "spoken" | SkipOutcome | "interrupted";
export type InterruptReason =
  | "pause"
  | "seek"
  | "video-change"
  | "ad"
  | "disabled"
  | "replaced"
  | "output-change"
  | "timeout"
  | "error";

/** One narrated, skipped or interrupted cue. Times are media seconds unless noted. */
export interface NarrationLogEntry {
  gapId: string;
  text: string;
  priority: NarrationCue["priority"];
  source?: NarrationCue["source"];
  outcome: NarrationOutcome;
  /** Spoken on request (Alt+Shift+R), not in its gap; never counts as talk-over. */
  repeat?: boolean;
  output: NarrationOutput;
  /** Wall clock (ms since epoch) when it was spoken or skipped. */
  at: number;
  /** Media time when it was spoken or skipped. */
  mediaTime: number;
  gapStart: number;
  gapEnd: number;
  gapSeconds: number;
  playbackRate: number;
  rate: number;
  /** Words ÷ (2.5 × rate), wall seconds. */
  estimatedSeconds: number;
  /** Wall seconds from the speech start until dialogue resumes. */
  availableSeconds?: number;
  /** Measured speech time (TTS start → end or interruption), wall seconds. */
  durationSeconds?: number;
  endMediaTime?: number;
  /** `endMediaTime − gapEnd`; past the gap's 0.2 s padding it is talk-over. */
  overrunSeconds?: number;
  /** TTS speech that ran into the next line of dialogue. */
  talkOver?: boolean;
  reason?: InterruptReason;
  error?: string;
}

export interface NarrationCounts {
  spoken: number;
  skippedLate: number;
  skippedOverlap: number;
  skippedRate: number;
  interrupted: number;
  repeats: number;
  /** In-gap TTS cues with a measured end. */
  measured: number;
  talkOver: number;
}

/** Everything about narration in a tab; the benchmark computes talk-over rate from `log`. */
export interface NarrationState {
  videoId: string;
  enabled: boolean;
  output: NarrationOutput;
  speaking: { gapId: string; text: string; repeat: boolean } | null;
  ducked: boolean;
  lastCue: { gapId: string; text: string } | null;
  counts: NarrationCounts;
  /** This video's entries, oldest first (at most `LOG_LIMIT`). */
  log: NarrationLogEntry[];
  updatedAt: number;
}

export interface Utterance {
  text: string;
  rate: number;
  /** How long a port without end events (the screen reader) should consider itself speaking. */
  holdMs: number;
}

export type SpeechEvent =
  | { type: "start" }
  | { type: "end"; durationMs?: number }
  | { type: "interrupted" }
  | { type: "error"; error: string };

/** How a cue is delivered: `chrome.tts`, or the viewer's own screen reader. */
export interface SpeechPort {
  speak(utterance: Utterance, onEvent: (event: SpeechEvent) => void): void;
  cancel(): void;
}

export interface NarratorDeps {
  port: () => SpeechPort;
  /** null when ducking is off or there is no video. */
  ducker: () => Ducker | null;
  playback: () => { time: number; playbackRate: number };
  settings: () => { rate: number; output: NarrationOutput };
  now?: () => number;
  onChange?: () => void;
}

export const LOG_LIMIT = 1000;
/** Speech that hasn't ended this long after its estimate is given up on (volume restored). */
export const WATCHDOG_EXTRA_MS = 4000;
const MIN_HOLD_MS = 1500;

const round3 = (n: number) => Math.round(n * 1000) / 1000;

interface Current {
  cue: NarrationCue;
  entry: NarrationLogEntry;
  token: number;
  startedAt: number;
  ducker: Ducker | null;
  watchdog: ReturnType<typeof setTimeout>;
}

/**
 * Speaks one cue at a time with ducking and keeps the narration log. Timing decisions are the
 * planner's; this owns the utterance lifecycle: a new utterance or `interrupt()` cancels the
 * current one, late events from a cancelled utterance are ignored, and a watchdog ends speech
 * whose end event never arrives.
 */
export class Narrator {
  readonly log: NarrationLogEntry[] = [];
  private current: Current | null = null;
  private token = 0;
  private last: NarrationCue | null = null;
  private readonly now: () => number;

  constructor(private readonly deps: NarratorDeps) {
    this.now = deps.now ?? Date.now;
  }

  get speaking(): { cue: NarrationCue; repeat: boolean } | null {
    return this.current ? { cue: this.current.cue, repeat: !!this.current.entry.repeat } : null;
  }

  get lastCue(): NarrationCue | null {
    return this.last;
  }

  speak(cue: NarrationCue, { repeat = false } = {}): void {
    this.interrupt("replaced");
    const { time, playbackRate } = this.deps.playback();
    const { rate, output } = this.deps.settings();
    const estimate = speechSeconds(cue.text, rate);
    const entry: NarrationLogEntry = {
      ...this.base(cue, "spoken", time, playbackRate, rate, output),
      ...(repeat
        ? { repeat: true }
        : { availableSeconds: round3(availableSeconds(cue, time, playbackRate)) }),
    };
    const holdMs = Math.max(MIN_HOLD_MS, estimate * 1000);
    const token = ++this.token;
    const ducker = this.deps.ducker();
    ducker?.duck(holdMs + WATCHDOG_EXTRA_MS + 500);
    const watchdog = setTimeout(() => {
      if (this.current?.token !== token) return;
      this.deps.port().cancel();
      this.finish("interrupted", { reason: "timeout" });
    }, holdMs + WATCHDOG_EXTRA_MS);
    this.current = { cue, entry, token, startedAt: this.now(), ducker, watchdog };
    this.last = cue;
    this.deps.onChange?.();

    this.deps.port().speak({ text: cue.text, rate, holdMs }, (event) => {
      const current = this.current;
      if (current?.token !== token) return;
      switch (event.type) {
        case "start":
          current.startedAt = this.now();
          break;
        case "end":
          this.finish("spoken", { durationMs: event.durationMs });
          break;
        case "interrupted":
          this.finish("interrupted", { reason: "error", error: "interrupted by another speaker" });
          break;
        case "error":
          this.finish("interrupted", { reason: "error", error: event.error });
          break;
      }
    });
  }

  /** Speaks the last cue again right away, with ducking. Returns false if there is none. */
  repeat(): boolean {
    if (!this.last) return false;
    this.speak(this.last, { repeat: true });
    return true;
  }

  /** Stops the current utterance (logged as interrupted) and restores the volume. */
  interrupt(reason: InterruptReason): void {
    if (!this.current) return;
    this.deps.port().cancel();
    this.finish("interrupted", { reason });
  }

  skip(cue: NarrationCue, outcome: SkipOutcome): void {
    const { time, playbackRate } = this.deps.playback();
    const { rate, output } = this.deps.settings();
    this.push(this.base(cue, outcome, time, playbackRate, rate, output));
    this.deps.onChange?.();
  }

  /** A short spoken confirmation (e.g. "Descriptions off"); not ducked or logged. */
  announce(text: string): void {
    this.interrupt("replaced");
    this.token++;
    this.deps
      .port()
      .speak({ text, rate: this.deps.settings().rate, holdMs: MIN_HOLD_MS }, () => {});
  }

  /** New video: stops speech and clears the log and last cue. */
  reset(): void {
    this.interrupt("video-change");
    this.log.length = 0;
    this.last = null;
    this.deps.onChange?.();
  }

  private finish(
    outcome: "spoken" | "interrupted",
    detail: { durationMs?: number; reason?: InterruptReason; error?: string },
  ): void {
    const current = this.current;
    if (!current) return;
    this.current = null;
    this.token++;
    clearTimeout(current.watchdog);
    current.ducker?.restore();
    const { entry } = current;
    const { time } = this.deps.playback();
    const durationMs = detail.durationMs ?? this.now() - current.startedAt;
    entry.outcome = outcome;
    entry.durationSeconds = round3(durationMs / 1000);
    entry.endMediaTime = round3(time);
    if (!entry.repeat) {
      entry.overrunSeconds = round3(time - entry.gapEnd);
      if (outcome === "spoken" && entry.output === "tts") {
        entry.talkOver = entry.overrunSeconds > GAP_PADDING_SECONDS;
      }
    }
    if (detail.reason) entry.reason = detail.reason;
    if (detail.error) entry.error = detail.error;
    this.push(entry);
    this.deps.onChange?.();
  }

  private base(
    cue: NarrationCue,
    outcome: NarrationOutcome,
    time: number,
    playbackRate: number,
    rate: number,
    output: NarrationOutput,
  ): NarrationLogEntry {
    return {
      gapId: cue.gapId,
      text: cue.text,
      priority: cue.priority,
      ...(cue.source ? { source: cue.source } : {}),
      outcome,
      output,
      at: this.now(),
      mediaTime: round3(time),
      gapStart: cue.start,
      gapEnd: cue.end,
      gapSeconds: round3(cue.end - cue.start),
      playbackRate,
      rate,
      estimatedSeconds: round3(speechSeconds(cue.text, rate)),
    };
  }

  private push(entry: NarrationLogEntry): void {
    this.log.push(entry);
    if (this.log.length > LOG_LIMIT) this.log.splice(0, this.log.length - LOG_LIMIT);
  }
}

export function summarize(log: readonly NarrationLogEntry[]): NarrationCounts {
  const counts: NarrationCounts = {
    spoken: 0,
    skippedLate: 0,
    skippedOverlap: 0,
    skippedRate: 0,
    interrupted: 0,
    repeats: 0,
    measured: 0,
    talkOver: 0,
  };
  for (const e of log) {
    if (e.repeat) {
      counts.repeats++;
      continue;
    }
    if (e.outcome === "spoken") counts.spoken++;
    else if (e.outcome === "skipped-late") counts.skippedLate++;
    else if (e.outcome === "skipped-overlap") counts.skippedOverlap++;
    else if (e.outcome === "skipped-rate") counts.skippedRate++;
    else counts.interrupted++;
    if (e.talkOver !== undefined) {
      counts.measured++;
      if (e.talkOver) counts.talkOver++;
    }
  }
  return counts;
}
