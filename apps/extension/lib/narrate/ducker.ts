/** Default volume multiplier while a description is spoken, as professional audio description does. */
export const DEFAULT_DUCK_LEVEL = 0.35;

/** Anything with a writable volume in [0, 1], e.g. an `HTMLMediaElement`. */
export interface VolumeTarget {
  volume: number;
}

/** Volumes closer than this are the same; anything else after we ducked was set by the user. */
const VOLUME_EPSILON = 0.005;

/**
 * Lowers the video while narration plays and puts the user's exact volume back afterwards.
 *
 * - `duck(holdMs)` saves the volume once and lowers it to `volume × level`; it restores itself
 *   after `holdMs` even if `restore()` never comes (lost TTS end event, crashed worker).
 * - A volume change we didn't make while ducked is the user's: it is kept on restore.
 */
export class Ducker {
  level: number;
  private base: number | null = null;
  private applied: number | null = null;
  private userChanged = false;
  private safety: ReturnType<typeof setTimeout> | undefined;

  constructor(
    readonly media: VolumeTarget,
    level = DEFAULT_DUCK_LEVEL,
  ) {
    this.level = level;
  }

  get ducked(): boolean {
    return this.base !== null;
  }

  duck(holdMs: number): void {
    if (this.base === null) {
      this.base = this.media.volume;
      this.userChanged = false;
    }
    this.observe();
    if (!this.userChanged) {
      this.applied = Math.round(this.base * this.level * 1000) / 1000;
      this.media.volume = this.applied;
    }
    clearTimeout(this.safety);
    this.safety = setTimeout(() => this.restore(), Math.max(0, holdMs));
  }

  /** Call on every `volumechange`. */
  observe(): void {
    if (this.applied === null || this.userChanged) return;
    if (Math.abs(this.media.volume - this.applied) > VOLUME_EPSILON) this.userChanged = true;
  }

  restore(): void {
    clearTimeout(this.safety);
    this.safety = undefined;
    if (this.base === null) return;
    this.observe();
    if (!this.userChanged) this.media.volume = this.base;
    this.base = null;
    this.applied = null;
    this.userChanged = false;
  }
}
