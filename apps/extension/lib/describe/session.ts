import {
  type DescribeCue,
  type DescribeMode,
  type Gap,
  type KeyframeRef,
  mergeRegistry,
  type RegistryEntry,
  type Track,
} from "@btl/core";
import type { ApiError, DescribeOutcome, TrackOutcome } from "./api.ts";
import { nextDescribeCall, type PlannedCall, pushRecentCues, splitLongGaps } from "./plan.ts";

export type DescriptionStatus =
  | "idle" // no video
  | "checking-cache" // GET /v1/tracks in flight
  | "waiting-captions" // no gaps yet
  | "no-captions" // caption capture gave up: nothing to fit narration around
  | "live" // describing ahead of upcoming gaps
  | "complete" // a finished cached track covers the video; no live calls ($0)
  | "rate-limited"
  | "quota-exceeded" // this install's daily allowance
  | "budget-exhausted" // the project's global cap
  | "error"; // last call failed (5xx, network); later gaps are still tried

export interface DescriptionCue extends DescribeCue {
  /** `cache`: from the shared track; `live`: described in this tab. */
  source: "cache" | "live";
}

/** Everything T9b (narration) and T10 (side panel) need about the current video's descriptions. */
export interface DescriptionState {
  videoId: string;
  mode: DescribeMode;
  /** Sorted by start; at most one per gap. */
  cues: DescriptionCue[];
  /** Gap ids with a describe request in flight. */
  pending: string[];
  status: DescriptionStatus;
  /** What the track cache had for this video and mode. */
  cache: "unknown" | "none" | "partial" | "complete";
  /** Live describe spend in this tab since the page loaded (all videos), USD. */
  spentUsd: number;
  /** Live describe spend for this video (sum of its calls' `costUsd`), USD. */
  videoSpentUsd: number;
  /** Describe calls made for this video. */
  calls: number;
  /** Request → cues ready of the last successful call, ms. */
  lastLatencyMs?: number;
  lastError?: ApiError;
  updatedAt: number;
}

/** A keyframe kept for describing: core's ref plus its 512 px JPEG data URL. */
export interface Keyframe extends KeyframeRef {
  image: string;
}

/** Identifies one request, so a response for another video or session is ignored. */
export interface DescribeTicket {
  videoId: string;
  epoch: number;
  gapIds: string[];
  /** The described point before this call, restored if it fails. */
  since: number;
}

/** Identifies a smart pause check, so an answer for another video or session is ignored. */
export interface PauseCheckTicket {
  videoId: string;
  epoch: number;
}

export interface CaptionInput {
  videoId: string;
  gaps: readonly Gap[];
  status: "waiting" | "enabling-captions" | "reading-transcript" | "ready" | "unavailable";
}

/** About 24 × ≤ 120 KB JPEGs at most. */
export const KEYFRAME_BUFFER_SIZE = 24;
/** Each gap gets one retry after a 5xx or network error. */
const MAX_ATTEMPTS = 2;

const BLOCKING_STATUS: Partial<Record<ApiError["code"], DescriptionStatus>> = {
  rate_limited: "rate-limited",
  install_quota: "quota-exceeded",
  budget_exhausted: "budget-exhausted",
};

/**
 * Description state for one tab's current video. Pure: the content script feeds it caption
 * gaps, keyframes, playback position and API outcomes; it decides what to request next.
 */
export class DescriptionSession {
  private current: DescriptionState | null = null;
  private epoch = 0;
  private gaps: Gap[] = [];
  private keyframes: Keyframe[] = [];
  private since = Number.NEGATIVE_INFINITY;
  private registry: RegistryEntry[] = [];
  private recent: string[] = [];
  private readonly done = new Set<string>();
  private readonly attempts = new Map<string, number>();
  private cacheCues: DescriptionCue[] = [];
  private blockedUntil = 0;
  private spentUsd = 0;
  private captionsUnavailable = false;

  constructor(
    private readonly onChange: (state: DescriptionState | null) => void = () => {},
    private readonly now: () => number = Date.now,
  ) {}

  get state(): DescriptionState | null {
    return this.current;
  }

  /** Registry and recent cue texts to send with the next request. */
  get context(): { registry: RegistryEntry[]; recentCues: string[] } {
    return { registry: this.registry, recentCues: this.recent };
  }

  get bufferedKeyframes(): readonly Keyframe[] {
    return this.keyframes;
  }

  get plannedGaps(): readonly Gap[] {
    return this.gaps;
  }

  /** Starts (or restarts, e.g. on a mode change) a video. Returns the epoch for cache lookups. */
  start(videoId: string, mode: DescribeMode): number {
    this.epoch++;
    this.gaps = [];
    this.keyframes = [];
    this.since = Number.NEGATIVE_INFINITY;
    this.registry = [];
    this.recent = [];
    this.done.clear();
    this.attempts.clear();
    this.cacheCues = [];
    this.blockedUntil = 0;
    this.captionsUnavailable = false;
    this.current = {
      videoId,
      mode,
      cues: [],
      pending: [],
      status: "checking-cache",
      cache: "unknown",
      spentUsd: this.spentUsd,
      videoSpentUsd: 0,
      calls: 0,
      updatedAt: this.now(),
    };
    this.emit();
    return this.epoch;
  }

  clear(): void {
    if (!this.current) return;
    this.epoch++;
    this.current = null;
    this.gaps = [];
    this.keyframes = [];
    this.onChange(null);
  }

  /** Gaps from caption capture; long silences are split exactly as in batch. */
  setCaptions(captions: CaptionInput): void {
    const state = this.current;
    if (!state || captions.videoId !== state.videoId) return;
    this.gaps = splitLongGaps(captions.gaps);
    this.captionsUnavailable = captions.status === "unavailable" && captions.gaps.length === 0;
    this.refreshStatus();
  }

  /** Applies the track cache lookup started with `start()`'s epoch. */
  applyTrack(videoId: string, epoch: number, outcome: TrackOutcome): boolean {
    const state = this.current;
    if (!state || state.videoId !== videoId || epoch !== this.epoch) return false;
    if (!outcome.ok) {
      // Cache unavailable: describe live rather than not at all.
      state.cache = "none";
    } else if (!outcome.track || outcome.track.mode !== state.mode) {
      state.cache = "none";
    } else {
      state.cache = outcome.track.status;
      this.cacheCues = cachedCues(outcome.track);
      const live = state.cues.filter((c) => c.source === "live");
      state.cues = mergeCues(this.cacheCues, live);
      for (const cue of this.cacheCues) this.done.add(cue.gapId);
      this.recent = pushRecentCues(
        [],
        this.cacheCues.map((c) => c.text),
      );
    }
    this.refreshStatus();
    return true;
  }

  /** True when the gap is described, cached (by id or overlapping time), or given up on. */
  isDone = (gap: Gap): boolean =>
    this.done.has(gap.id) || this.cacheCues.some((c) => c.start < gap.end && c.end > gap.start);

  /** Adds a keyframe from the sampler; older ones fall out of the ring buffer. */
  addKeyframe(keyframe: Keyframe): void {
    if (!this.current) return;
    this.keyframes.push(keyframe);
    if (this.keyframes.length > KEYFRAME_BUFFER_SIZE) {
      this.keyframes.splice(0, this.keyframes.length - KEYFRAME_BUFFER_SIZE);
    }
  }

  /**
   * After a seek, keyframes from the old position no longer show what is on screen. Done gaps stay
   * done (never re-described); in-flight requests are still accepted when they return.
   */
  seek(): void {
    this.keyframes = [];
    this.since = Number.NEGATIVE_INFINITY;
  }

  /**
   * The request to make now, if any; its gaps become pending. One request is in flight at a time,
   * so the registry and recent cues always carry forward in order.
   */
  plan(
    currentTime: number,
    playbackRate: number,
  ): { ticket: DescribeTicket; call: PlannedCall<Keyframe> } | null {
    const state = this.current;
    if (!state || !this.canDescribe() || state.pending.length > 0) return null;
    const call = nextDescribeCall({
      gaps: this.gaps,
      keyframes: this.keyframes,
      currentTime,
      playbackRate,
      isDone: this.isDone,
      pending: new Set(state.pending),
      since: this.since,
    });
    if (!call) return null;
    const ticket: DescribeTicket = {
      videoId: state.videoId,
      epoch: this.epoch,
      gapIds: call.gaps.map((g) => g.id),
      since: this.since,
    };
    this.since = Math.max(currentTime, ...call.keyframes.map((k) => k.timestamp));
    for (const id of ticket.gapIds) this.attempts.set(id, (this.attempts.get(id) ?? 0) + 1);
    state.pending = [...ticket.gapIds];
    state.calls++;
    this.refreshStatus();
    return { ticket, call };
  }

  /** Applies a describe outcome. Returns false for a stale ticket (another video or session). */
  resolve(ticket: DescribeTicket, outcome: DescribeOutcome): boolean {
    const state = this.current;
    if (!state || ticket.videoId !== state.videoId || ticket.epoch !== this.epoch) return false;
    state.pending = state.pending.filter((id) => !ticket.gapIds.includes(id));

    if (outcome.ok) {
      const { response, latencyMs } = outcome;
      const wanted = new Set(ticket.gapIds);
      const live = response.cues
        .filter((c) => wanted.has(c.gapId))
        .map((c): DescriptionCue => ({ ...c, source: "live" }));
      // A gap the model left empty is done too: nothing new to say there.
      for (const id of ticket.gapIds) this.done.add(id);
      state.cues = mergeCues(state.cues, live);
      this.registry = mergeRegistry(this.registry, response.registry);
      this.recent = pushRecentCues(
        this.recent,
        live.map((c) => c.text),
      );
      this.spentUsd += response.costUsd;
      state.spentUsd = this.spentUsd;
      state.videoSpentUsd += response.costUsd;
      state.lastLatencyMs = latencyMs;
      delete state.lastError;
      this.refreshStatus("live");
      return true;
    }

    const { error } = outcome;
    state.lastError = error;
    if (BLOCKING_STATUS[error.code]) {
      // Not the gaps' fault: they can be requested again once the backoff ends.
      for (const id of ticket.gapIds) this.attempts.set(id, (this.attempts.get(id) ?? 1) - 1);
      this.blockedUntil = error.retryAt ?? this.now() + 60_000;
    } else {
      const retryable = error.code === "upstream" || error.code === "network";
      for (const id of ticket.gapIds) {
        if (!retryable || (this.attempts.get(id) ?? 0) >= MAX_ATTEMPTS) this.done.add(id);
      }
    }
    // Let the frames this call carried be sent again with the next one.
    this.since = Math.min(this.since, ticket.since);
    this.refreshStatus(BLOCKING_STATUS[error.code] ?? "error");
    return true;
  }

  private canDescribe(): boolean {
    const state = this.current;
    if (!state || state.status === "checking-cache" || state.cache === "complete") return false;
    return this.now() >= this.blockedUntil;
  }

  /**
   * Smart pause: a one-off describe call outside the gap schedule, asking whether a change needs a
   * pause. Null when calls are refused (no video, cache lookup running, a complete cached track,
   * which promises $0, or a backoff). Counts as a call for this video.
   */
  beginPauseCheck(): PauseCheckTicket | null {
    const state = this.current;
    if (!state || !this.canDescribe()) return null;
    state.calls++;
    this.emit();
    return { videoId: state.videoId, epoch: this.epoch };
  }

  /** Applies a pause check's cost, registry and errors. Returns false for a stale ticket. */
  resolvePauseCheck(ticket: PauseCheckTicket, outcome: DescribeOutcome): boolean {
    const state = this.current;
    if (!state || ticket.videoId !== state.videoId || ticket.epoch !== this.epoch) return false;
    if (outcome.ok) {
      const { response } = outcome;
      this.registry = mergeRegistry(this.registry, response.registry);
      this.spentUsd += response.costUsd;
      state.spentUsd = this.spentUsd;
      state.videoSpentUsd += response.costUsd;
      this.emit();
      return true;
    }
    const blocking = BLOCKING_STATUS[outcome.error.code];
    if (blocking) {
      state.lastError = outcome.error;
      this.blockedUntil = outcome.error.retryAt ?? this.now() + 60_000;
      this.refreshStatus(blocking);
    }
    return true;
  }

  /** Text said outside a gap (a smart pause), so later calls don't describe it again. */
  noteSpoken(text: string): void {
    this.recent = pushRecentCues(this.recent, [text]);
  }

  private refreshStatus(preferred?: DescriptionStatus): void {
    const state = this.current;
    if (!state) return;
    let status: DescriptionStatus;
    if (state.cache === "unknown") status = "checking-cache";
    else if (state.cache === "complete") status = "complete";
    else if (this.now() < this.blockedUntil && state.lastError)
      status = BLOCKING_STATUS[state.lastError.code] ?? "error";
    else if (preferred) status = preferred;
    else if (this.gaps.length === 0)
      status = this.captionsUnavailable ? "no-captions" : "waiting-captions";
    else if (state.status === "error" && state.lastError) status = "error";
    else status = "live";
    state.status = status;
    this.emit();
  }

  /** Re-evaluates time-based status (backoff ended); call from the scheduler tick. */
  tick(): void {
    const state = this.current;
    if (!state) return;
    const blocked = ["rate-limited", "quota-exceeded", "budget-exhausted"].includes(state.status);
    if (blocked && this.now() >= this.blockedUntil) this.refreshStatus("live");
  }

  private emit(): void {
    if (!this.current) return;
    this.current.updatedAt = this.now();
    this.onChange(this.current);
  }
}

/** A cached track's cues as description cues; cues without an id get `g<startMs>`. */
export function cachedCues(track: Track): DescriptionCue[] {
  return track.cues
    .filter((c) => c.text.trim() && c.end > c.start)
    .map((c) => ({
      gapId: c.id ?? `g${Math.round(c.start * 1000)}`,
      start: c.start,
      end: c.end,
      text: c.text,
      priority: c.priority ?? "essential",
      source: "cache" as const,
    }));
}

/** Later cues replace earlier ones for the same gap; the result is sorted by start. */
export function mergeCues(
  existing: readonly DescriptionCue[],
  incoming: readonly DescriptionCue[],
): DescriptionCue[] {
  const byGap = new Map(existing.map((c) => [c.gapId, c]));
  for (const cue of incoming) byGap.set(cue.gapId, cue);
  return [...byGap.values()].sort((a, b) => a.start - b.start);
}
