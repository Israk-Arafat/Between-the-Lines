import { type CaptionCue, type Gap, planGaps } from "@btl/core";
import { parseTimedTextBody } from "./timedtext.ts";
import { type TrackTraits, trackScore } from "./tracks.ts";
import { rowsToCues, type TranscriptRow } from "./transcript.ts";
import { parseTimedTextUrl } from "./urls.ts";

export type CaptionSource = "timedtext" | "transcript-panel" | "none";
export type CaptureStatus =
  | "waiting"
  | "enabling-captions"
  | "reading-transcript"
  | "ready"
  | "unavailable";

/** Everything later stages need about the current video's dialogue. */
export interface CaptionState {
  videoId: string;
  title: string;
  /** Seconds; 0 until known. */
  duration: number;
  cues: CaptionCue[];
  gaps: Gap[];
  source: CaptionSource;
  status: CaptureStatus;
  /** The captured caption track, when `source` is `"timedtext"`. */
  track?: { lang: string; asr: boolean; translatedTo?: string };
  /** `Date.now()` of the last change. */
  updatedAt: number;
}

interface TimedTextCapture {
  cues: CaptionCue[];
  traits: TrackTraits & { translatedTo?: string };
  score: number;
}

/** How many videos' early captures to keep (they can arrive before the navigation event). */
const PENDING_LIMIT = 4;

/**
 * Per-video caption state for one tab. Pure: the content script feeds it captures and video
 * metadata, and it re-plans gaps whenever cues or duration change.
 */
export class CaptionStore {
  private current: CaptionState | null = null;
  private currentScore = -1;
  private readonly captures = new Map<string, TimedTextCapture>();

  constructor(
    private readonly onChange: (state: CaptionState | null) => void = () => {},
    private readonly preferredLang = "en",
    private readonly now: () => number = Date.now,
  ) {}

  get state(): CaptionState | null {
    return this.current;
  }

  /** Resets state for a new video, applying any capture that arrived before navigation. */
  startVideo(videoId: string, meta: { title?: string; duration?: number } = {}): void {
    if (this.current?.videoId === videoId) {
      this.updateMeta(videoId, meta);
      return;
    }
    this.currentScore = -1;
    this.current = {
      videoId,
      title: meta.title ?? "",
      duration: meta.duration ?? 0,
      cues: [],
      gaps: [],
      source: "none",
      status: "waiting",
      updatedAt: this.now(),
    };
    const early = this.captures.get(videoId);
    if (early) this.applyTimedText(early);
    else this.emit();
  }

  /** Leaves video pages (home, search…): there is no current video. */
  clear(): void {
    if (!this.current) return;
    this.current = null;
    this.currentScore = -1;
    this.onChange(null);
  }

  updateMeta(videoId: string, meta: { title?: string; duration?: number }): void {
    const state = this.current;
    if (!state || state.videoId !== videoId) return;
    let changed = false;
    if (meta.title && meta.title !== state.title) {
      state.title = meta.title;
      changed = true;
    }
    if (meta.duration && Math.abs(meta.duration - state.duration) > 0.5) {
      state.duration = meta.duration;
      state.gaps = this.plan(state.cues);
      changed = true;
    }
    if (changed) this.emit();
  }

  setStatus(videoId: string, status: CaptureStatus): void {
    const state = this.current;
    if (!state || state.videoId !== videoId || state.status === status) return;
    state.status = status;
    this.emit();
  }

  /**
   * Records a captured timedtext response. Returns the video id it belongs to when it parsed to
   * at least one cue (YouTube answers some requests with an empty 200), otherwise null.
   */
  addTimedText(url: string, body: string): string | null {
    const params = parseTimedTextUrl(url);
    if (!params) return null;
    let cues: CaptionCue[];
    try {
      cues = parseTimedTextBody(body, params.fmt);
    } catch {
      return null;
    }
    if (!cues.length) return null;

    const traits = {
      lang: params.lang,
      asr: params.kind === "asr",
      translated: !!params.translatedTo,
      ...(params.translatedTo ? { translatedTo: params.translatedTo } : {}),
    };
    const capture: TimedTextCapture = {
      cues,
      traits,
      score: trackScore(traits, this.preferredLang),
    };
    const previous = this.captures.get(params.videoId);
    if (!previous || capture.score >= previous.score) {
      this.captures.delete(params.videoId);
      this.captures.set(params.videoId, capture);
      while (this.captures.size > PENDING_LIMIT) {
        const oldest = this.captures.keys().next().value;
        if (oldest === undefined) break;
        this.captures.delete(oldest);
      }
    }
    if (this.current?.videoId === params.videoId) this.applyTimedText(capture);
    return params.videoId;
  }

  /** Uses transcript rows, unless a timedtext track has already been captured for the video. */
  addTranscript(videoId: string, rows: readonly TranscriptRow[]): boolean {
    const state = this.current;
    if (!state || state.videoId !== videoId || state.source === "timedtext" || !rows.length)
      return false;
    state.cues = rowsToCues(rows, state.duration || undefined);
    state.gaps = this.plan(state.cues);
    state.source = "transcript-panel";
    state.status = "ready";
    delete state.track;
    this.emit();
    return true;
  }

  private applyTimedText(capture: TimedTextCapture): void {
    const state = this.current;
    if (!state || (state.source === "timedtext" && capture.score < this.currentScore)) return;
    this.currentScore = capture.score;
    state.cues = capture.cues;
    state.gaps = this.plan(capture.cues);
    state.source = "timedtext";
    state.status = "ready";
    const { lang, asr, translatedTo } = capture.traits;
    state.track = translatedTo ? { lang, asr, translatedTo } : { lang, asr };
    this.emit();
  }

  private plan(cues: readonly CaptionCue[]): Gap[] {
    if (!cues.length) return [];
    const duration = this.current?.duration;
    return planGaps(cues, duration ? { duration } : {});
  }

  private emit(): void {
    if (!this.current) return;
    this.current.updatedAt = this.now();
    this.onChange(this.current);
  }
}
