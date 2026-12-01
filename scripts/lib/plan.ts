/** Pure planning helpers for `batch.ts`: no I/O, unit-tested in `scripts/test`. */
import { parseArgs } from "node:util";
import {
  type CaptionCue,
  costUsd,
  DescribeMode,
  type Gap,
  type KeyframeRef,
  MAX_FRAMES,
  type Usage,
  wordBudget,
} from "@btl/core";

export const DEPLOYED_API = "https://between-the-lines-api.nhnihal100200.workers.dev";
export const LOCAL_API = "http://127.0.0.1:8787";

export interface BatchOptions {
  film: string;
  mode: DescribeMode;
  dryRun: boolean;
  /** Only describe gaps that start before this many seconds. */
  limitSeconds?: number;
  maxCostUsd: number;
  api: string;
  /** Defaults to `batch-<film>-<mode>` per video. */
  installId?: string;
}

/**
 * `--api` alone (or `--api deployed`) targets the deployed Worker, `--api local` or no flag
 * targets `wrangler dev`, and anything else is used as the base URL.
 */
export function parseBatchArgs(argv: readonly string[]): BatchOptions {
  const normalized = argv.flatMap((arg, i) =>
    arg === "--api" && (argv[i + 1] === undefined || argv[i + 1]?.startsWith("--"))
      ? ["--api", "deployed"]
      : [arg],
  );
  const { values, positionals } = parseArgs({
    args: normalized,
    allowPositionals: true,
    options: {
      mode: { type: "string", default: "essential" },
      "dry-run": { type: "boolean", default: false },
      "limit-seconds": { type: "string" },
      "max-cost": { type: "string", default: "0.10" },
      api: { type: "string", default: "local" },
      "install-id": { type: "string" },
    },
  });

  const mode = DescribeMode.safeParse(values.mode);
  if (!mode.success) throw new Error(`--mode must be one of ${DescribeMode.options.join(", ")}`);
  const limitSeconds =
    values["limit-seconds"] === undefined
      ? undefined
      : positiveNumber(values["limit-seconds"], "--limit-seconds");
  const maxCostUsd = positiveNumber(values["max-cost"], "--max-cost");
  const film = positionals[0] ?? "tears-of-steel";
  const api =
    values.api === "deployed" ? DEPLOYED_API : values.api === "local" ? LOCAL_API : values.api;

  const installId = values["install-id"];
  if (installId !== undefined && !/^[A-Za-z0-9_-]{8,64}$/.test(installId)) {
    throw new Error("--install-id must be 8–64 letters, digits, _ or -");
  }
  return {
    film,
    mode: mode.data,
    dryRun: values["dry-run"],
    ...(limitSeconds === undefined ? {} : { limitSeconds }),
    maxCostUsd,
    api: api.replace(/\/+$/, ""),
    ...(installId === undefined ? {} : { installId }),
  };
}

function positiveNumber(value: string, flag: string): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`${flag} must be a positive number`);
  return n;
}

/** Reads `Duration: 00:12:14.13` from ffmpeg's stderr banner. */
export function parseFfmpegDuration(stderr: string): number {
  const match = /Duration:\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/.exec(stderr);
  if (!match) throw new Error("ffmpeg did not report a duration");
  const [, h, m, s] = match;
  return Number(h) * 3600 + Number(m) * 60 + Number(s);
}

export interface SplitOptions {
  /** Pieces longer than this are split. */
  maxSeconds: number;
  /** No piece is shorter than this. Must be at most half of `maxSeconds`. */
  minSeconds: number;
  /**
   * Share of a split piece the narrator may talk for. Long silences (an opening, a chase, a
   * film with no dialogue at all) carry music and sound, so narration should not fill them.
   */
  talkShare: number;
  /** Word cap for one split piece, whatever its length. */
  maxWordsPerPiece: number;
}

export const DEFAULT_SPLIT: SplitOptions = {
  maxSeconds: 12,
  minSeconds: 6,
  talkShare: 0.6,
  maxWordsPerPiece: 15,
};

/**
 * A piece that starts on a cut begins just before that keyframe, so keyframe selection (which
 * takes frames in `(since, gap.end]`) gives the cut to the piece it opens.
 */
const CUT_LEAD_SECONDS = 0.01;

/**
 * Splits long silences (an opening sequence, an action scene, the credits, or a whole film
 * without dialogue) into narration windows of `minSeconds`–`maxSeconds`, so narration follows the
 * picture instead of one long cue at the start. Pieces prefer to start on a shot cut. Each piece
 * gets its own id (`g<startMs>`, so the first keeps the gap's id) and a word budget for only
 * `talkShare` of its time, capped at `maxWordsPerPiece`, so the film is never narrated wall to
 * wall. Gaps up to `maxSeconds` keep their full budget: short gaps between lines are precious.
 */
export function splitLongGaps(
  gaps: readonly Gap[],
  cutTimes: readonly number[],
  options: SplitOptions = DEFAULT_SPLIT,
): Gap[] {
  const { maxSeconds, minSeconds, talkShare, maxWordsPerPiece } = options;
  return gaps.flatMap((gap) => {
    if (gap.end - gap.start <= maxSeconds) return [gap];
    const bounds = [gap.start];
    let cursor = gap.start;
    while (gap.end - cursor > maxSeconds) {
      const lo = cursor + minSeconds;
      const hi = Math.min(cursor + maxSeconds, gap.end - minSeconds);
      const target = cursor + maxSeconds * 0.75;
      const atCut = cutTimes
        .map((t) => t - CUT_LEAD_SECONDS)
        .filter((t) => t >= lo && t <= hi)
        .sort((a, b) => Math.abs(a - target) - Math.abs(b - target))[0];
      // With no cut in range, split evenly so the remainder never drops below minSeconds.
      const pieces = Math.ceil((gap.end - cursor) / maxSeconds);
      cursor = round3(atCut ?? cursor + (gap.end - cursor) / pieces);
      bounds.push(cursor);
    }
    bounds.push(gap.end);
    return bounds.slice(0, -1).map((start, i) => {
      const end = bounds[i + 1] ?? gap.end;
      return {
        id: `g${Math.round(start * 1000)}`,
        start,
        end,
        maxWords: Math.min(gap.maxWords, maxWordsPerPiece, wordBudget((end - start) * talkShare)),
      };
    });
  });
}

/** Keyframes worth sending for a gap: about one per 2.5 s of narration time, 2–8. */
export function framesForGap(gap: Pick<Gap, "start" | "end">): number {
  return Math.min(MAX_FRAMES, Math.max(2, Math.ceil((gap.end - gap.start) / 2.5)));
}

export interface PlannedGap<T extends KeyframeRef = KeyframeRef> {
  gap: Gap;
  keyframes: T[];
}

export interface PackOptions {
  maxFrames: number;
  maxGaps: number;
}

/** 4 gaps keeps the structured output well inside the worker's 700 output tokens. */
export const DEFAULT_PACK: PackOptions = { maxFrames: MAX_FRAMES, maxGaps: 4 };

/**
 * Groups consecutive gaps into describe calls of at most `maxFrames` distinct keyframes and
 * `maxGaps` gaps, preserving order so the registry and recent cues carry forward.
 */
export function packCalls<T extends KeyframeRef>(
  planned: readonly PlannedGap<T>[],
  options: PackOptions = DEFAULT_PACK,
): PlannedGap<T>[][] {
  const calls: PlannedGap<T>[][] = [];
  let current: PlannedGap<T>[] = [];
  let frames = new Set<number>();
  for (const item of planned) {
    const own = item.keyframes.map((k) => k.timestamp);
    const merged = new Set([...frames, ...own]);
    if (
      current.length > 0 &&
      (merged.size > options.maxFrames || current.length >= options.maxGaps)
    ) {
      calls.push(current);
      current = [];
      frames = new Set(own);
    } else {
      frames = merged;
    }
    current.push(item);
  }
  if (current.length > 0) calls.push(current);
  return calls;
}

/** Distinct keyframes of one call, in time order. */
export function callKeyframes<T extends KeyframeRef>(call: readonly PlannedGap<T>[]): T[] {
  const byTime = new Map<number, T>();
  for (const { keyframes } of call) for (const k of keyframes) byTime.set(k.timestamp, k);
  return [...byTime.values()].sort((a, b) => a.timestamp - b.timestamp);
}

export const CAPTION_CONTEXT_CHARS = 2000;

/** Dialogue around a call's gaps as `[m:ss] line` rows, dropping the oldest to fit 2,000 chars. */
export function captionContext(
  cues: readonly CaptionCue[],
  from: number,
  to: number,
  maxChars = CAPTION_CONTEXT_CHARS,
): string {
  const lines = cues
    .filter((c) => c.end >= from && c.start <= to && c.text.trim())
    .map((c) => `[${clock(c.start)}] ${c.text.replace(/\s+/g, " ").trim()}`);
  while (lines.length > 0 && lines.join("\n").length > maxChars) lines.shift();
  return lines.join("\n");
}

function clock(seconds: number): string {
  const s = Math.floor(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Keeps the last 5 cue texts (oldest first, 300 chars each) for `recentCues`. */
export function pushRecentCues(recent: readonly string[], texts: readonly string[]): string[] {
  return [...recent, ...texts.map((t) => t.slice(0, 300))].slice(-5);
}

/** Measured Dec 1: the stable prefix is ≈ 1.55K tokens and a 512 px keyframe ≈ 211 tokens. */
const PREFIX_TOKENS = 1_600;
const FRAME_TOKENS = 215;
const GAP_TOKENS = 30;
const CACHED_PREFIX_TOKENS = 1_500;
const MAX_OUTPUT_TOKENS = 700;

/** Typical usage of one describe call with a warm prefix cache, for `--dry-run`. */
export function estimateCallUsage(frames: number, gaps: number, captionChars: number): Usage {
  return {
    inputTokens:
      PREFIX_TOKENS + 150 + FRAME_TOKENS * frames + GAP_TOKENS * gaps + Math.ceil(captionChars / 4),
    cachedTokens: CACHED_PREFIX_TOKENS,
    outputTokens: 150 + 80 * gaps,
  };
}

/** The most one call can cost: nothing cached, full output, plus the worker's one retry. */
export function worstCaseCallUsd(frames: number, gaps: number, captionChars: number): number {
  const { inputTokens } = estimateCallUsage(frames, gaps, captionChars);
  return 2 * costUsd({ inputTokens, cachedTokens: 0, outputTokens: MAX_OUTPUT_TOKENS });
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}
