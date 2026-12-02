/** Pure planning helpers for `batch.ts`: no I/O, unit-tested in `scripts/test`. */
import { parseArgs } from "node:util";
import {
  type CaptionCue,
  costUsd,
  DescribeMode,
  type Gap,
  isNonSpeech,
  type KeyframeRef,
  MAX_FRAMES,
  maxOutputTokens,
  ReasoningEffort,
  type Usage,
  WORDS_PER_SECOND,
  wordBudget,
} from "@btl/core";

export const DEPLOYED_API = "https://between-the-lines-api.nhnihal100200.workers.dev";
export const LOCAL_API = "http://127.0.0.1:8787";

export interface BatchOptions {
  film: string;
  mode: DescribeMode;
  /** `quality` (default) for the published library; `standard` matches the live extension. */
  preset: PresetName;
  dryRun: boolean;
  /** Only describe gaps that start before this many seconds. */
  limitSeconds?: number;
  maxCostUsd: number;
  api: string;
  /** Defaults to `batch-<film>-<mode>-<prompt version>` per video. */
  installId?: string;
  /** A local video file to describe instead of `media/<film>.mp4` (a new, unlisted video). */
  video?: string;
  /** Its SRT or WebVTT subtitles; without them the video is treated as having no dialogue. */
  subtitles?: string;
  /** Title sent to the model for an unlisted video; defaults to the id. */
  title?: string;
  /** Videos described at once with `all`; each video's calls stay in order. */
  concurrency: number;
  /** Overrides the preset's reasoning effort, for A/B runs. */
  effort?: ReasoningEffort;
  /** Writes the track files here instead of media/, for A/B runs. */
  out?: string;
  /** Adds extended-description windows ({@link extendedGaps}); films can also set it. */
  extended: boolean;
}

export const PRESET_NAMES = ["quality", "standard"] as const;
export type PresetName = (typeof PRESET_NAMES)[number];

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
      preset: { type: "string", default: "quality" },
      "dry-run": { type: "boolean", default: false },
      "limit-seconds": { type: "string" },
      "max-cost": { type: "string", default: "0.25" },
      api: { type: "string", default: "local" },
      "install-id": { type: "string" },
      video: { type: "string" },
      subtitles: { type: "string" },
      title: { type: "string" },
      concurrency: { type: "string", default: "1" },
      effort: { type: "string" },
      out: { type: "string" },
      extended: { type: "boolean", default: false },
    },
  });

  const mode = DescribeMode.safeParse(values.mode);
  if (!mode.success) throw new Error(`--mode must be one of ${DescribeMode.options.join(", ")}`);
  const preset = PRESET_NAMES.find((p) => p === values.preset);
  if (!preset) throw new Error(`--preset must be one of ${PRESET_NAMES.join(", ")}`);
  const limitSeconds =
    values["limit-seconds"] === undefined
      ? undefined
      : positiveNumber(values["limit-seconds"], "--limit-seconds");
  const maxCostUsd = positiveNumber(values["max-cost"], "--max-cost");
  const concurrency = Math.floor(positiveNumber(values.concurrency, "--concurrency"));
  const film = positionals[0] ?? "tears-of-steel";
  const api =
    values.api === "deployed" ? DEPLOYED_API : values.api === "local" ? LOCAL_API : values.api;

  const installId = values["install-id"];
  if (installId !== undefined && !/^[A-Za-z0-9_-]{8,64}$/.test(installId)) {
    throw new Error("--install-id must be 8–64 letters, digits, _ or -");
  }
  if (values.video !== undefined && !/^[a-z0-9-]{1,48}$/.test(film)) {
    throw new Error("With --video, name the video with a lowercase id: batch my-video --video …");
  }
  const effort = values.effort === undefined ? undefined : ReasoningEffort.parse(values.effort);
  if (values.subtitles !== undefined && values.video === undefined) {
    throw new Error("--subtitles needs --video");
  }
  return {
    film,
    mode: mode.data,
    preset,
    dryRun: values["dry-run"],
    ...(limitSeconds === undefined ? {} : { limitSeconds }),
    maxCostUsd,
    api: api.replace(/\/+$/, ""),
    ...(installId === undefined ? {} : { installId }),
    ...(values.video === undefined ? {} : { video: values.video }),
    ...(values.subtitles === undefined ? {} : { subtitles: values.subtitles }),
    ...(values.title === undefined ? {} : { title: values.title }),
    concurrency,
    ...(effort === undefined ? {} : { effort }),
    ...(values.out === undefined ? {} : { out: values.out }),
    extended: values.extended,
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

/**
 * Narration windows for the quality preset: 3.5–8 s, so a cue spoken at a window's start is still
 * about what is on screen; a 12 s window used to describe things up to 7 s before they appeared.
 */
export const QUALITY_SPLIT: SplitOptions = {
  maxSeconds: 8,
  minSeconds: 3.5,
  talkShare: 0.7,
  maxWordsPerPiece: 15,
};

export interface SpanFrameOptions {
  /** Seconds between sampled frames inside the speaking span. */
  stepSeconds: number;
  /** Most sampled frames per gap (the first and last of the span are always kept). */
  maxFrames: number;
  /** The span runs this long past the cue's estimated speech. */
  slackSeconds: number;
  /** Detected keyframes from before the gap (since the last span) shown as lead-up context. */
  earlier: number;
}

export interface Preset {
  split: SplitOptions;
  /** Keyframe JPEG width in pixels. */
  frameWidth: number;
  effort: ReasoningEffort;
  /** Sample frames across each cue's speaking span; without it, send change-detector keyframes. */
  span?: SpanFrameOptions;
  pack: PackOptions;
  /** Measured tokens of one keyframe at `frameWidth`, for estimates. */
  frameTokens: number;
  /** Measured output tokens per call beyond the JSON (reasoning), for estimates. */
  reasoningTokens: number;
}

/** 4 gaps keeps the structured output well inside the worker's 700 output tokens. */
export const DEFAULT_PACK: PackOptions = { maxFrames: MAX_FRAMES, maxGaps: 4 };

export const PRESETS: Readonly<Record<PresetName, Preset>> = {
  /** What prompt v4 shipped with, and what the extension does live: cheap and fast. */
  standard: {
    split: DEFAULT_SPLIT,
    frameWidth: 512,
    effort: "minimal",
    pack: DEFAULT_PACK,
    frameTokens: 215,
    reasoningTokens: 0,
  },
  /** Offline library: short windows, frames from while the cue is spoken, 768 px, medium effort. */
  quality: {
    split: QUALITY_SPLIT,
    frameWidth: 768,
    effort: "medium",
    span: { stepSeconds: 1.5, maxFrames: 4, slackSeconds: 1, earlier: 2 },
    pack: { maxFrames: MAX_FRAMES, maxGaps: 3 },
    frameTokens: 470,
    reasoningTokens: 700,
  },
};

/** When a gap's cue has been spoken (at 2.5 words per second) plus `slack`, within the gap. */
export function speakingSpanEnd(gap: Gap, slackSeconds: number): number {
  return Math.min(gap.end, gap.start + gap.maxWords / WORDS_PER_SECOND + slackSeconds);
}

/**
 * Frames for one gap in the quality preset: pictures sampled every `stepSeconds` from just after
 * the gap starts to the end of its speaking span (what is on screen while the cue is heard), plus
 * up to `earlier` detected keyframes since the previous span as lead-up. Returns [] when the
 * change detector saw nothing new since `since`, so static stretches are not re-described.
 */
export function spanFramesForGap(
  keyframes: readonly KeyframeRef[],
  gap: Gap,
  since: number,
  options: SpanFrameOptions,
): KeyframeRef[] {
  const spanEnd = speakingSpanEnd(gap, options.slackSeconds);
  if (!keyframes.some((k) => k.timestamp > since && k.timestamp <= spanEnd)) return [];

  const first = Math.min(gap.start + 0.25, spanEnd);
  const times: number[] = [];
  for (let t = first; t < spanEnd - 0.5; t += options.stepSeconds) times.push(t);
  times.push(spanEnd);
  const sampled = evenly(times, options.maxFrames).map(
    (t): KeyframeRef => ({ timestamp: round2(t), kind: "drift", score: 0 }),
  );
  const lead = keyframes
    .filter((k) => k.timestamp > since && k.timestamp <= gap.start - 0.3)
    .slice(-options.earlier);
  return [...lead, ...sampled].sort((a, b) => a.timestamp - b.timestamp);
}

export interface ExtendedOptions {
  /** Least time between two windows, and between a window and a real gap. */
  minSpacingSeconds: number;
  /** Word budget of each window, whatever its length. */
  maxWords: number;
  /** Shortest window, for sentences that run straight into the next one. */
  minSeconds: number;
}

export const EXTENDED: ExtendedOptions = { minSpacingSeconds: 15, maxWords: 12, minSeconds: 0.3 };

const SENTENCE_END = /[.!?…]["'”’)\]]*$/;

/**
 * Extended audio description (WCAG 1.2.7) for videos whose speech leaves no room, such as a
 * screen tutorial that keeps saying "click here": windows at the end of a spoken sentence where
 * the picture changed since the last window or gap. Each lasts as long as the pause after the
 * sentence (at least `minSeconds`) but carries a full word budget, so its cue usually does not fit;
 * the web player pauses the video while such a cue is spoken. Returns only the new windows.
 */
export function extendedGaps(
  captions: readonly CaptionCue[],
  keyframes: readonly KeyframeRef[],
  gaps: readonly Gap[],
  options: ExtendedOptions = EXTENDED,
): Gap[] {
  const speech = captions
    .filter((c) => c.end > c.start && !isNonSpeech(c.text))
    .slice()
    .sort((a, b) => a.start - b.start);
  const taken = new Set(gaps.map((g) => g.id));
  const added: Gap[] = [];
  let last = Number.NEGATIVE_INFINITY;
  for (const [i, cue] of speech.entries()) {
    if (!SENTENCE_END.test(cue.text.trim())) continue;
    const start = round3(cue.end);
    const near = (g: Gap) =>
      Math.abs(g.start - start) < options.minSpacingSeconds || (g.start <= start && start <= g.end);
    if (start - last < options.minSpacingSeconds || gaps.some(near)) continue;
    const since = Math.max(last, ...gaps.filter((g) => g.end <= start).map((g) => g.end));
    if (!keyframes.some((k) => k.timestamp > since && k.timestamp <= start)) continue;
    const next = speech[i + 1]?.start ?? start + options.minSeconds;
    const end = round3(start + Math.max(options.minSeconds, Math.min(next - start, 1.5)));
    const id = `g${Math.round(start * 1000)}`;
    if (taken.has(id)) continue;
    taken.add(id);
    added.push({ id, start, end, maxWords: options.maxWords });
    last = start;
  }
  return added;
}

/** Up to `n` items spread evenly, always keeping the first and the last. */
function evenly<T>(items: readonly T[], n: number): T[] {
  if (items.length <= n) return items.slice();
  if (n <= 1) return items.slice(0, n);
  return Array.from(
    { length: n },
    (_, i) => items[Math.round((i * (items.length - 1)) / (n - 1))] as T,
  );
}

export interface PlannedGap<T extends KeyframeRef = KeyframeRef> {
  gap: Gap;
  keyframes: T[];
}

export interface PackOptions {
  maxFrames: number;
  maxGaps: number;
}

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
const PREFIX_TOKENS = 1_900;
const GAP_TOKENS = 30;
const CACHED_PREFIX_TOKENS = 1_800;

/** Typical usage of one describe call with a warm prefix cache, for `--dry-run`. */
export function estimateCallUsage(
  frames: number,
  gaps: number,
  captionChars: number,
  preset: Preset = PRESETS.standard,
): Usage {
  return {
    inputTokens:
      PREFIX_TOKENS +
      150 +
      (preset.frameTokens + 15) * frames +
      GAP_TOKENS * gaps +
      Math.ceil(captionChars / 4),
    cachedTokens: CACHED_PREFIX_TOKENS,
    outputTokens: 150 + 80 * gaps + preset.reasoningTokens,
  };
}

/** The most one call can cost: nothing cached, full output, plus the worker's one retry. */
export function worstCaseCallUsd(
  frames: number,
  gaps: number,
  captionChars: number,
  preset: Preset = PRESETS.standard,
): number {
  const { inputTokens } = estimateCallUsage(frames, gaps, captionChars, preset);
  return (
    2 * costUsd({ inputTokens, cachedTokens: 0, outputTokens: maxOutputTokens(preset.effort) })
  );
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}
