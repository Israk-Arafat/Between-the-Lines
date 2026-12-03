import { countWords, GAP_PADDING_SECONDS } from "@btl/core";
import type { Ducker } from "./ducker.ts";
import { availableSeconds, type NarrationCue, type SkipOutcome, speechSeconds } from "./timing.ts";

export type NarrationOutput = "tts" | "screen-reader";
/** `paused-description`: smart pause stopped the video to say it (see `pauseSeconds`). */
export type NarrationOutcome = "spoken" | SkipOutcome | "interrupted" | "paused-description";
export type InterruptReason =
  | "pause"
  | "seek"
  | "video-change"
  | "ad"
  | "disabled"
  | "replaced"
  | "output-change"
  | "timeout"
  | "error"
  /** Dialogue resumed while TTS was still speaking: cut rather than talk over it. */
  | "dialogue"
  /** The viewer pressed play, a key or the mouse during a smart pause. */
  | "interaction";

/** One narrated, skipped or interrupted cue. Times are media seconds unless noted. */
export interface NarrationLogEntry {
  gapId: string;
  text: string;
  priority: NarrationCue["priority"];
  source?: NarrationCue["source"];
  outcome: NarrationOutcome;
  /** Spoken on request (Alt+Shift+L), not in its gap; never counts as talk-over. */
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
  /** `speechSeconds(text, rate)` before calibration, wall seconds. */
  estimatedSeconds: number;
  /** The voice calibration in effect (`Narrator.speechFactor`). */
  speechFactor: number;
  /** Wall seconds from the speech start until dialogue resumes. */
  availableSeconds?: number;
  /** Measured speech time (TTS start → end or interruption), wall seconds. */
  durationSeconds?: number;
  /** Media position when Chrome reports that speech actually began. */
  speechStartMediaTime?: number;
  endMediaTime?: number;
  /** `endMediaTime − gapEnd`; past the gap's 0.2 s padding it is talk-over. */
  overrunSeconds?: number;
  /** TTS speech (spoken or cut) that ran into the next line of dialogue. */
  talkOver?: boolean;
  /**
   * Smart pause only: wall seconds the video was held paused (pause → resume or cancellation).
   * `reason` is set when the viewer or something else cut it short.
   */
  pauseSeconds?: number;
  /** Smart pause only: playback was resumed automatically. */
  resumed?: boolean;
  reason?: InterruptReason;
  error?: string;
}

export interface NarrationCounts {
  spoken: number;
  skippedLate: number;
  skippedOverlap: number;
  skippedRate: number;
  interrupted: number;
  /** Of `interrupted`: TTS cut when dialogue resumed. */
  cutAtDialogue: number;
  repeats: number;
  /** Smart pauses (`paused-description`), whether or not they were cut short. */
  pauses: number;
  /** In-gap TTS cues with a measured end. */
  measured: number;
  talkOver: number;
}

/** Everything about narration in a tab; the benchmark computes talk-over rate from `log`. */
export interface NarrationState {
  videoId: string;
  enabled: boolean;
  output: NarrationOutput;
  speaking: { gapId: string; text: string; repeat: boolean; pause?: boolean } | null;
  ducked: boolean;
  /** TTS voice calibration (measured ÷ estimated speech time) used for fit checks. */
  speechFactor: number;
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
/** Calibration bounds: never assume a voice is faster than 2.5 words/s × rate, or 2× slower. */
export const MIN_SPEECH_FACTOR = 1;
export const MAX_SPEECH_FACTOR = 2;
/** Shorter cues are too dominated by start-up latency to calibrate from. */
const CALIBRATION_MIN_WORDS = 4;
/** In-gap speech is cut this long before dialogue resumes, to cover tick and stop latency. */
export const CUT_LEAD_SECONDS = 0.1;
const MIN_HOLD_MS = 1500;

const round3 = (n: number) => Math.round(n * 1000) / 1000;

interface Current {
  cue: NarrationCue;
  entry: NarrationLogEntry;
  token: number;
  /** A smart pause utterance: the video is paused, so no ducking and no gap to fit. */
  pause: boolean;
  onDone?: (entry: NarrationLogEntry) => void;
  /** When the port was asked to speak, used if the voice omits its start event. */
  requestedAt: number;
  startedAt: number | null;
  ducker: Ducker | null;
  watchdog: ReturnType<typeof setTimeout>;
}

export interface SpeakOptions {
  /** Alt+Shift+L: spoken right away, not in its gap. */
  repeat?: boolean;
  /**
   * Smart pause: the video is paused while this is said. Logged as `paused-description`, never
   * ducked or cut at dialogue.
   */
  pause?: boolean;
  /** Said first on screen-reader output only (TTS users get it from the page's live region). */
  screenReaderPrefix?: string;
  /** Called once with the log entry when the utterance ends or is interrupted. */
  onDone?: (entry: NarrationLogEntry) => void;
}

/**
 * Speaks one cue at a time with ducking and keeps the narration log. Timing decisions are the
 * planner's; this owns the utterance lifecycle: a new utterance or `interrupt()` cancels the
 * current one, late events from a cancelled utterance are ignored, and a watchdog ends speech
 * whose end event never arrives.
 *
 * It also calibrates the voice: `speechFactor` is measured ÷ estimated speech time, rising quickly
 * after a slow utterance and falling slowly, so the planner's fit checks match the real voice.
 */
export class Narrator {
  readonly log: NarrationLogEntry[] = [];
  private current: Current | null = null;
  private token = 0;
  private last: NarrationCue | null = null;
  private factor = MIN_SPEECH_FACTOR;
  private readonly now: () => number;

  constructor(private readonly deps: NarratorDeps) {
    this.now = deps.now ?? Date.now;
  }

  get speaking(): { cue: NarrationCue; repeat: boolean; pause: boolean } | null {
    return this.current
      ? { cue: this.current.cue, repeat: !!this.current.entry.repeat, pause: this.current.pause }
      : null;
  }

  get lastCue(): NarrationCue | null {
    return this.last;
  }

  /** Measured ÷ estimated speech time of the TTS voice so far, in [1, 2]. */
  get speechFactor(): number {
    return this.factor;
  }

  resetSpeechCalibration(): void {
    this.factor = MIN_SPEECH_FACTOR;
  }

  speak(cue: NarrationCue, options: SpeakOptions = {}): void {
    const { repeat = false, pause = false } = options;
    this.interrupt("replaced");
    const { time, playbackRate } = this.deps.playback();
    const { rate, output } = this.deps.settings();
    const estimate = speechSeconds(cue.text, rate) * (output === "tts" ? this.factor : 1);
    const entry: NarrationLogEntry = {
      ...this.base(cue, pause ? "paused-description" : "spoken", time, playbackRate, rate, output),
      ...(repeat
        ? { repeat: true }
        : pause
          ? {}
          : { availableSeconds: round3(availableSeconds(cue, time, playbackRate)) }),
    };
    const text =
      output === "screen-reader" && options.screenReaderPrefix
        ? `${options.screenReaderPrefix} ${cue.text}`
        : cue.text;
    const holdMs = Math.max(MIN_HOLD_MS, estimate * 1000);
    const token = ++this.token;
    const ducker = pause ? null : this.deps.ducker();
    ducker?.duck(holdMs + WATCHDOG_EXTRA_MS + 500);
    const arm = () =>
      setTimeout(() => {
        if (this.current?.token !== token) return;
        this.deps.port().cancel();
        this.finish("interrupted", { reason: "timeout" });
      }, holdMs + WATCHDOG_EXTRA_MS);
    this.current = {
      cue,
      entry,
      token,
      pause,
      ...(options.onDone ? { onDone: options.onDone } : {}),
      requestedAt: this.now(),
      startedAt: null,
      ducker,
      watchdog: arm(),
    };
    this.last = cue;
    this.deps.onChange?.();

    this.deps.port().speak({ text, rate, holdMs }, (event) => {
      const current = this.current;
      if (current?.token !== token) return;
      switch (event.type) {
        case "start":
          current.startedAt = this.now();
          if (current.entry.output === "tts") {
            current.entry.speechStartMediaTime = round3(this.deps.playback().time);
          }
          // A cold voice can take seconds to start: time the watchdog from the real start.
          clearTimeout(current.watchdog);
          current.watchdog = arm();
          current.ducker?.duck(holdMs + WATCHDOG_EXTRA_MS + 500);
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

  /**
   * Cuts in-gap TTS speech still running when dialogue resumes (the gap's end plus its padding,
   * less `CUT_LEAD_SECONDS`).
   * Call on every tick; returns true if it cut.
   */
  enforceGapEnd(time: number): boolean {
    const entry = this.current?.entry;
    if (!entry || entry.repeat || this.current?.pause || entry.output !== "tts") return false;
    if (time < entry.gapEnd + GAP_PADDING_SECONDS - CUT_LEAD_SECONDS) return false;
    this.interrupt("dialogue");
    return true;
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
    const durationMs = detail.durationMs ?? this.now() - (current.startedAt ?? current.requestedAt);
    entry.outcome = current.pause ? "paused-description" : outcome;
    entry.durationSeconds = round3(durationMs / 1000);
    entry.endMediaTime = round3(time);
    if (!entry.repeat && !current.pause) {
      entry.overrunSeconds = round3(time - entry.gapEnd);
      if (entry.output === "tts" && (outcome === "spoken" || detail.reason === "dialogue")) {
        entry.talkOver = entry.overrunSeconds > GAP_PADDING_SECONDS;
      }
    }
    if (detail.reason) entry.reason = detail.reason;
    if (detail.error) entry.error = detail.error;
    if (current.startedAt !== null || outcome === "spoken") {
      this.calibrate(entry, durationMs / 1000, outcome);
    }
    this.push(entry);
    current.onDone?.(entry);
    this.deps.onChange?.();
  }

  private calibrate(
    entry: NarrationLogEntry,
    elapsed: number,
    outcome: "spoken" | "interrupted",
  ): void {
    if (entry.output !== "tts" || entry.repeat) return;
    const cut = entry.reason === "dialogue";
    if (outcome !== "spoken" && !cut) return;
    if (entry.estimatedSeconds <= 0) return;
    if (countWords(entry.text) < CALIBRATION_MIN_WORDS) return;
    const ratio = elapsed / entry.estimatedSeconds;
    // A cut utterance only tells us the voice is at least this slow.
    if (cut && ratio <= this.factor) return;
    const next =
      ratio > this.factor ? (this.factor + ratio) / 2 : this.factor * 0.85 + ratio * 0.15;
    this.factor = Math.min(MAX_SPEECH_FACTOR, Math.max(MIN_SPEECH_FACTOR, round3(next)));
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
      speechFactor: this.factor,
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
    cutAtDialogue: 0,
    repeats: 0,
    pauses: 0,
    measured: 0,
    talkOver: 0,
  };
  for (const e of log) {
    if (e.repeat) {
      counts.repeats++;
      continue;
    }
    if (e.outcome === "paused-description") counts.pauses++;
    else if (e.outcome === "spoken") counts.spoken++;
    else if (e.outcome === "skipped-late") counts.skippedLate++;
    else if (e.outcome === "skipped-overlap") counts.skippedOverlap++;
    else if (e.outcome === "skipped-rate") counts.skippedRate++;
    else {
      counts.interrupted++;
      if (e.reason === "dialogue") counts.cutAtDialogue++;
    }
    if (e.talkOver !== undefined) {
      counts.measured++;
      if (e.talkOver) counts.talkOver++;
    }
  }
  return counts;
}
