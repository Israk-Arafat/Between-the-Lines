/** Volume multiplier while a description is spoken, as professional audio description does. */
export const DUCK_LEVEL = 0.35;

/** Anything with a writable volume in [0, 1], e.g. an `HTMLMediaElement`. */
export interface VolumeTarget {
  volume: number;
}

/**
 * Lowers the video while narration plays and restores it afterwards.
 * If the viewer changes the volume while ducked, their new volume is kept on restore.
 */
export class Ducker {
  enabled: boolean;
  private readonly level: number;
  private base: number | null = null;
  private applied: number | null = null;

  constructor(
    private readonly media: VolumeTarget,
    options: { enabled?: boolean; level?: number } = {},
  ) {
    this.enabled = options.enabled ?? true;
    this.level = options.level ?? DUCK_LEVEL;
  }

  get ducked(): boolean {
    return this.base !== null;
  }

  duck(): void {
    if (!this.enabled) return;
    if (this.base === null) this.base = this.media.volume;
    this.applied = Math.round(this.base * this.level * 1000) / 1000;
    this.media.volume = this.applied;
  }

  restore(): void {
    if (this.base === null) return;
    const userChanged = this.applied !== null && Math.abs(this.media.volume - this.applied) > 0.005;
    if (!userChanged) this.media.volume = this.base;
    this.base = null;
    this.applied = null;
  }
}

export interface SpokenCue {
  text: string;
  start: number;
  end: number;
}

/** How a cue is delivered: the browser's voice, or the viewer's own screen reader. */
export interface SpeechPort {
  /** Starts delivering `cue`; must call `onEnd` once when finished. */
  speak(cue: SpokenCue, onEnd: () => void): void;
  cancel(): void;
}

/**
 * Speaks one cue at a time. A new cue cancels one still speaking, so two descriptions never
 * overlap; the video stays ducked from the start of a cue until the last one ends.
 */
export class Narrator {
  private token = 0;
  private current: SpokenCue | null = null;
  private last: SpokenCue | null = null;

  constructor(
    private port: SpeechPort,
    private readonly ducker: Pick<Ducker, "duck" | "restore">,
  ) {}

  get speaking(): boolean {
    return this.current !== null;
  }

  get lastCue(): SpokenCue | null {
    return this.last;
  }

  setPort(port: SpeechPort): void {
    this.stop();
    this.port = port;
  }

  say(cue: SpokenCue): void {
    if (this.current) this.port.cancel();
    const token = ++this.token;
    this.current = cue;
    this.last = cue;
    this.ducker.duck();
    this.port.speak(cue, () => {
      if (token !== this.token) return;
      this.current = null;
      this.ducker.restore();
    });
  }

  /** Repeats the most recent cue. Returns false if nothing has been spoken yet. */
  repeat(): boolean {
    if (!this.last) return false;
    this.say(this.last);
    return true;
  }

  stop(): void {
    this.token++;
    if (this.current) this.port.cancel();
    this.current = null;
    this.ducker.restore();
  }
}
