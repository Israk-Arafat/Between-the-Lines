import type { InterruptReason, NarrationLogEntry } from "./narrator.ts";
import type { DuePause } from "./smart-pause.ts";
import type { NarrationCue } from "./timing.ts";

/** The parts of an `HTMLVideoElement` a smart pause uses. */
export interface PausablePlayer {
  readonly paused: boolean;
  readonly currentTime: number;
  pause(): void;
  play(): unknown;
}

export interface PauseRunnerDeps {
  player: () => PausablePlayer | null;
  /** Say the pause text (`Narrator.speak` with `pause: true`); `done` gets the log entry. */
  speak: (cue: NarrationCue, done: (entry: NarrationLogEntry) => void) => void;
  /** Stop the pause speech; the narrator logs it with this reason and calls `done`. */
  stopSpeech: (reason: InterruptReason) => void;
  /** Tell screen-reader users the video was paused (the page's polite live region). */
  announce: (text: string) => void;
  now?: () => number;
  onChange?: () => void;
}

export const PAUSE_ANNOUNCEMENT = "Paused for description";
/** A beat of silence between the description and the video coming back. */
export const RESUME_DELAY_MS = 300;
/** The video's own `pause` event arrives asynchronously; it is ours if it comes this soon. */
const OWN_PAUSE_EVENT_MS = 1000;
/** Speech that ended by itself, or failed on our side: nobody asked to stop, so play on. */
const RESUME_AFTER = new Set<InterruptReason | undefined>([undefined, "timeout", "error"]);

const round3 = (n: number) => Math.round(n * 1000) / 1000;

interface Active {
  pausedAt: number;
  entry: NarrationLogEntry | null;
  resumeTimer?: ReturnType<typeof setTimeout>;
}

/**
 * Runs one smart pause: pauses the video, announces it, speaks the description, then resumes.
 * If the viewer presses play, seeks or interacts meanwhile, the speech stops and the video is
 * left as the viewer put it (never auto-resumed). The log entry gets `pauseSeconds` and `resumed`.
 */
export class PauseRunner {
  private active: Active | null = null;
  private ownPauseUntil = 0;
  private readonly now: () => number;

  constructor(private readonly deps: PauseRunnerDeps) {
    this.now = deps.now ?? Date.now;
  }

  get running(): boolean {
    return this.active !== null;
  }

  /** Starts the pause; false if the video isn't playing or a pause is already running. */
  start(pause: Pick<DuePause, "text">): boolean {
    const player = this.deps.player();
    if (!player || player.paused || this.active) return false;
    const active: Active = { pausedAt: this.now(), entry: null };
    this.active = active;
    this.ownPauseUntil = this.now() + OWN_PAUSE_EVENT_MS;
    player.pause();
    this.deps.announce(PAUSE_ANNOUNCEMENT);
    const time = player.currentTime;
    const cue: NarrationCue = {
      gapId: `p${Math.round(time * 1000)}`,
      start: time,
      end: time,
      text: pause.text,
      priority: "essential",
      source: "live",
    };
    this.deps.onChange?.();
    this.deps.speak(cue, (entry) => this.spoken(active, entry));
    return true;
  }

  /** The video's `pause` event: true if it was ours, so narration should ignore it. */
  onPauseEvent(): boolean {
    const own = this.now() <= this.ownPauseUntil;
    this.ownPauseUntil = 0;
    return own;
  }

  /** The video's `play` event. Our own resume happens after the pause has ended, so any play
   * while a pause runs is the viewer's. */
  onPlayEvent(): void {
    this.cancel("interaction");
  }

  onSeek(): void {
    this.cancel("seek");
  }

  /** A key press or click on the page. */
  onInteraction(): void {
    this.cancel("interaction");
  }

  /** Stops the pause without resuming (viewer action, ad, new video, descriptions off). */
  cancel(reason: InterruptReason): void {
    const active = this.active;
    if (!active) return;
    if (!active.entry) {
      this.deps.stopSpeech(reason);
      if (this.active !== active) return;
    } else {
      // Said in full; the viewer acted before the video came back.
      clearTimeout(active.resumeTimer);
    }
    this.end(active, false);
  }

  private spoken(active: Active, entry: NarrationLogEntry): void {
    if (this.active !== active) return;
    active.entry = entry;
    if (!RESUME_AFTER.has(entry.reason)) {
      this.end(active, false);
      return;
    }
    active.resumeTimer = setTimeout(() => this.resume(active), RESUME_DELAY_MS);
  }

  private resume(active: Active): void {
    if (this.active !== active) return;
    const player = this.deps.player();
    this.end(active, !!player?.paused);
    if (player?.paused) {
      const played = player.play();
      if (played instanceof Promise) played.catch(() => {});
    }
  }

  private end(active: Active, resumed: boolean): void {
    if (active.entry) {
      active.entry.pauseSeconds = round3((this.now() - active.pausedAt) / 1000);
      active.entry.resumed = resumed;
    }
    this.active = null;
    this.deps.onChange?.();
  }
}
