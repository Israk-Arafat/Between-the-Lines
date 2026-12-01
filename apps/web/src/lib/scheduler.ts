/** A cue with a time window in seconds. */
export interface TimedCue {
  start: number;
  end: number;
}

/** A jump larger than this (or any jump backwards) is treated as a seek, not playback. */
export const SEEK_THRESHOLD_SECONDS = 1.5;
/** After a seek, a cue that started this recently is still spoken. */
export const LATE_START_TOLERANCE_SECONDS = 0.35;

/**
 * Decides which description cue to speak as playback time advances.
 *
 * Call `update(currentTime)` on every tick. It returns the cue to start speaking, or `null`.
 * Each cue fires at most once per pass; cues skipped over by a seek are not spoken, and when a
 * slow tick passes several cues only the newest one still inside its window is returned.
 */
export class CueScheduler<C extends TimedCue> {
  private readonly cues: readonly C[];
  private next = 0;
  private lastTime: number | null = null;

  constructor(cues: readonly C[]) {
    this.cues = cues.slice().sort((a, b) => a.start - b.start || a.end - b.end);
  }

  /** Re-positions after a seek: cues starting at or after `time` (with a small tolerance) are pending. */
  reset(time: number): void {
    this.lastTime = time;
    this.next = firstIndexAtOrAfter(this.cues, time - LATE_START_TOLERANCE_SECONDS);
  }

  update(time: number): C | null {
    if (this.lastTime === null || isSeek(this.lastTime, time)) {
      this.reset(time);
    }
    this.lastTime = time;

    let due: C | null = null;
    while (this.next < this.cues.length) {
      const cue = this.cues[this.next];
      if (!cue || cue.start > time) break;
      this.next++;
      if (time < cue.end) due = cue;
    }
    return due;
  }
}

export function isSeek(previous: number, current: number): boolean {
  return current < previous || current - previous > SEEK_THRESHOLD_SECONDS;
}

/** Index of the first cue whose start is `>= time`. Cues must be sorted by start. */
export function firstIndexAtOrAfter(cues: readonly TimedCue[], time: number): number {
  let lo = 0;
  let hi = cues.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((cues[mid]?.start ?? 0) < time) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Index of the last cue that has started by `time`, or -1. Cues must be sorted by start. */
export function lastStartedIndex(cues: readonly TimedCue[], time: number): number {
  let lo = 0;
  let hi = cues.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((cues[mid]?.start ?? 0) <= time) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}
