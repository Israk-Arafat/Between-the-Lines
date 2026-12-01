/**
 * Scene-change detection on raw pixels. Pure and environment-agnostic: callers pass RGBA bytes
 * (from an OffscreenCanvas in the extension, or a decoded frame in the Node batch script).
 */

import type { Gap } from "./gaps.ts";

/** A small grayscale image: one luma byte (0–255) per pixel, row-major. */
export interface Thumbnail {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

/** A pixel rectangle inside a source frame. */
export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ThumbnailOptions {
  /**
   * Source region to downscale. `"auto"` (default) crops symmetric black letterbox/pillarbox bars,
   * `"full"` uses the whole frame. Pass a fixed rect to lock the crop across samples.
   */
  crop?: CropRect | "auto" | "full";
}

export const THUMB_WIDTH = 64;
export const THUMB_HEIGHT = 36;

/** Rows/columns darker than this (mean luma) with no pixel above `BAR_MAX_LUMA` count as bars. */
const BAR_MEAN_LUMA = 20;
const BAR_MAX_LUMA = 48;
/** Bars thinner than this fraction of the frame are ignored; thicker than the cap are not bars. */
const BAR_MIN_FRACTION = 0.02;
const BAR_MAX_FRACTION = 0.3;

function luma(px: ArrayLike<number>, i: number): number {
  return 0.299 * (px[i] ?? 0) + 0.587 * (px[i + 1] ?? 0) + 0.114 * (px[i + 2] ?? 0);
}

function checkFrame(rgba: ArrayLike<number>, width: number, height: number): void {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new RangeError(`Invalid frame size ${width}×${height}`);
  }
  if (rgba.length < width * height * 4) {
    throw new RangeError(`RGBA buffer too short for ${width}×${height}: ${rgba.length} bytes`);
  }
}

/**
 * Finds the picture inside black letterbox (top/bottom) or pillarbox (left/right) bars.
 * Bars must be symmetric-ish (the thinner side wins) and end at a clearly non-dark line, so dark
 * scenes and black frames are not cropped.
 */
export function findContentRect(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
): CropRect {
  checkFrame(rgba, width, height);

  const isDarkRun = (start: number, step: number, count: number): boolean => {
    let sum = 0;
    for (let k = 0, i = start; k < count; k++, i += step) {
      const y = luma(rgba, i);
      if (y > BAR_MAX_LUMA) return false;
      sum += y;
    }
    return sum / count <= BAR_MEAN_LUMA;
  };
  const barSize = (
    length: number,
    isDark: (index: number) => boolean,
    fromEnd: boolean,
  ): number => {
    const cap = Math.floor(length * BAR_MAX_FRACTION);
    for (let n = 0; n <= cap; n++) {
      if (!isDark(fromEnd ? length - 1 - n : n)) return n;
    }
    return 0;
  };
  const symmetric = (a: number, b: number, length: number): number => {
    const bar = Math.min(a, b);
    return bar >= Math.max(1, Math.ceil(length * BAR_MIN_FRACTION)) ? bar : 0;
  };

  const rowDark = (y: number) => isDarkRun(y * width * 4, 4, width);
  const barY = symmetric(barSize(height, rowDark, false), barSize(height, rowDark, true), height);
  const contentHeight = height - 2 * barY;

  const colDark = (x: number) => isDarkRun((barY * width + x) * 4, width * 4, contentHeight);
  const barX = symmetric(barSize(width, colDark, false), barSize(width, colDark, true), width);

  return { x: barX, y: barY, width: width - 2 * barX, height: contentHeight };
}

interface Span {
  from: number;
  weights: Float64Array;
}

/** Area-average weights mapping `srcLen` pixels onto `dstLen` bins (works for up- and downscaling). */
function spans(srcLen: number, dstLen: number): Span[] {
  const scale = srcLen / dstLen;
  const out: Span[] = [];
  for (let i = 0; i < dstLen; i++) {
    const a = i * scale;
    const b = (i + 1) * scale;
    const from = Math.floor(a);
    const to = Math.min(srcLen, Math.ceil(b - 1e-9));
    const weights = new Float64Array(to - from);
    for (let j = from; j < to; j++) {
      weights[j - from] = (Math.min(b, j + 1) - Math.max(a, j)) / scale;
    }
    out.push({ from, weights });
  }
  return out;
}

/** Separable area-average resample of a single-channel image read through `sample(x, y)`. */
function resample(
  srcWidth: number,
  srcHeight: number,
  dstWidth: number,
  dstHeight: number,
  sample: (x: number, y: number) => number,
): Float64Array {
  const xs = spans(srcWidth, dstWidth);
  const ys = spans(srcHeight, dstHeight);
  const rows = new Float64Array(srcHeight * dstWidth);
  for (let y = 0; y < srcHeight; y++) {
    for (let i = 0; i < dstWidth; i++) {
      const { from, weights } = xs[i] as Span;
      let sum = 0;
      for (let k = 0; k < weights.length; k++) sum += (weights[k] ?? 0) * sample(from + k, y);
      rows[y * dstWidth + i] = sum;
    }
  }
  const out = new Float64Array(dstWidth * dstHeight);
  for (let j = 0; j < dstHeight; j++) {
    const { from, weights } = ys[j] as Span;
    for (let i = 0; i < dstWidth; i++) {
      let sum = 0;
      for (let k = 0; k < weights.length; k++) {
        sum += (weights[k] ?? 0) * (rows[(from + k) * dstWidth + i] ?? 0);
      }
      out[j * dstWidth + i] = sum;
    }
  }
  return out;
}

function resolveCrop(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  crop: ThumbnailOptions["crop"] = "auto",
): CropRect {
  if (crop === "auto") return findContentRect(rgba, width, height);
  if (crop === "full") return { x: 0, y: 0, width, height };
  const x = Math.max(0, Math.min(width - 1, Math.floor(crop.x)));
  const y = Math.max(0, Math.min(height - 1, Math.floor(crop.y)));
  return {
    x,
    y,
    width: Math.max(1, Math.min(width - x, Math.floor(crop.width))),
    height: Math.max(1, Math.min(height - y, Math.floor(crop.height))),
  };
}

/** Downscales an RGBA frame to a 64×36 grayscale (Rec. 601 luma) thumbnail by area averaging. */
export function toThumbnail(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  options: ThumbnailOptions = {},
): Thumbnail {
  checkFrame(rgba, width, height);
  const rect = resolveCrop(rgba, width, height, options.crop);
  const values = resample(rect.width, rect.height, THUMB_WIDTH, THUMB_HEIGHT, (x, y) =>
    luma(rgba, ((rect.y + y) * width + rect.x + x) * 4),
  );
  const data = new Uint8Array(values.length);
  for (let i = 0; i < values.length; i++) data[i] = Math.round(values[i] ?? 0);
  return { width: THUMB_WIDTH, height: THUMB_HEIGHT, data };
}

/**
 * 64-bit difference hash: the thumbnail is area-averaged to 9×8 and each bit records whether a
 * cell is brighter than its right neighbour. Robust to brightness and contrast changes.
 */
export function dHash(thumb: Thumbnail): bigint {
  const grid = resample(
    thumb.width,
    thumb.height,
    9,
    8,
    (x, y) => thumb.data[y * thumb.width + x] ?? 0,
  );
  let hash = 0n;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const bit = (grid[y * 9 + x] ?? 0) > (grid[y * 9 + x + 1] ?? 0) ? 1n : 0n;
      hash = (hash << 1n) | bit;
    }
  }
  return hash;
}

function popcount32(n: number): number {
  let v = n - ((n >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

/** Number of differing bits between two 64-bit hashes (0–64). */
export function hamming(a: bigint, b: bigint): number {
  const x = BigInt.asUintN(64, a ^ b);
  return popcount32(Number(x & 0xffffffffn)) + popcount32(Number(x >> 32n));
}

function checkSameSize(a: Thumbnail, b: Thumbnail): void {
  if (a.width !== b.width || a.height !== b.height || a.data.length !== b.data.length) {
    throw new RangeError(
      `Thumbnail size mismatch: ${a.width}×${a.height} vs ${b.width}×${b.height}`,
    );
  }
}

/** Mean absolute pixel difference, normalized to 0–1. */
export function meanAbsDiff(a: Thumbnail, b: Thumbnail): number {
  checkSameSize(a, b);
  let sum = 0;
  for (let i = 0; i < a.data.length; i++) sum += Math.abs((a.data[i] ?? 0) - (b.data[i] ?? 0));
  return sum / (a.data.length * 255);
}

/** Mean and standard deviation of a thumbnail's luma, normalized to 0–1. */
export function thumbnailStats(thumb: Thumbnail): { mean: number; std: number } {
  const n = thumb.data.length;
  let sum = 0;
  let sumSq = 0;
  for (let i = 0; i < n; i++) {
    const v = (thumb.data[i] ?? 0) / 255;
    sum += v;
    sumSq += v * v;
  }
  const mean = sum / n;
  return { mean, std: Math.sqrt(Math.max(0, sumSq / n - mean * mean)) };
}

/**
 * Mean absolute difference after normalizing both thumbnails to zero mean and unit contrast,
 * rescaled by the larger contrast so it reads on the same 0–1 scale as `meanAbsDiff`.
 * Fades and exposure changes (gain/offset of the same picture) score ≈ 0.
 */
export function contrastDiff(a: Thumbnail, b: Thumbnail): number {
  checkSameSize(a, b);
  const sa = thumbnailStats(a);
  const sb = thumbnailStats(b);
  if (sa.std === 0 || sb.std === 0) return meanAbsDiff(a, b);
  const ma = sa.mean * 255;
  const mb = sb.mean * 255;
  const ka = 1 / (sa.std * 255);
  const kb = 1 / (sb.std * 255);
  let sum = 0;
  for (let i = 0; i < a.data.length; i++) {
    sum += Math.abs(((a.data[i] ?? 0) - ma) * ka - ((b.data[i] ?? 0) - mb) * kb);
  }
  return Math.min(1, (sum / a.data.length) * Math.max(sa.std, sb.std));
}

export type ChangeKind = "cut" | "drift";

/** A change is over a threshold when either measure reaches it. */
export interface ChangeThresholds {
  /** Contrast-normalized mean absolute difference, 0–1. */
  mad: number;
  /** dHash Hamming distance, 0–64. */
  hamming: number;
}

export interface ChangeDetectorOptions {
  cut?: Partial<ChangeThresholds>;
  drift?: Partial<ChangeThresholds>;
  /** Seconds that must pass after a keyframe before the next one (suppresses flicker storms). */
  minInterval?: number;
  /** Samples whose luma standard deviation (0–1) is below this are fades/blank frames and skipped. */
  minContrast?: number;
}

export const DEFAULT_CHANGE_OPTIONS = {
  cut: { mad: 0.25, hamming: 20 },
  drift: { mad: 0.1, hamming: 10 },
  minInterval: 1,
  minContrast: 0.03,
} as const;

export interface ChangeEvent {
  /** Sample time in seconds; this sample is the new keyframe. */
  timestamp: number;
  /** `cut` when the picture changed suddenly since the last keyframe, `drift` when gradually. */
  kind: ChangeKind;
  /** Change vs the previous keyframe relative to the cut thresholds; ≥ 1 is cut-sized. */
  score: number;
  /** The first keyframe has no reference and reports score 1, mad 1, hamming 64. */
  mad: number;
  hamming: number;
}

interface Sample {
  timestamp: number;
  thumb: Thumbnail;
  hash: bigint;
  flat: boolean;
}

interface Difference {
  mad: number;
  hamming: number;
}

/**
 * Decides which sampled frames (~every 500 ms) are worth keeping as keyframes.
 * Each sample is compared against the last keyframe, not the previous sample, so slow drift
 * (pans, zooms) accumulates until it crosses the drift threshold.
 * The first sample is always a keyframe. Feeding an earlier timestamp (a seek back) starts over.
 */
export class ChangeDetector {
  readonly cut: ChangeThresholds;
  readonly drift: ChangeThresholds;
  readonly minInterval: number;
  readonly minContrast: number;

  private keyframe: Sample | null = null;
  private previous: Sample | null = null;
  private lastTimestamp = Number.NEGATIVE_INFINITY;
  private suddenSinceKeyframe = false;

  constructor(options: ChangeDetectorOptions = {}) {
    this.cut = { ...DEFAULT_CHANGE_OPTIONS.cut, ...options.cut };
    this.drift = { ...DEFAULT_CHANGE_OPTIONS.drift, ...options.drift };
    this.minInterval = options.minInterval ?? DEFAULT_CHANGE_OPTIONS.minInterval;
    this.minContrast = options.minContrast ?? DEFAULT_CHANGE_OPTIONS.minContrast;
  }

  /** Forgets all state; the next sample becomes a keyframe. Call on seeks or source changes. */
  reset(): void {
    this.keyframe = null;
    this.previous = null;
    this.lastTimestamp = Number.NEGATIVE_INFINITY;
    this.suddenSinceKeyframe = false;
  }

  /** Feeds one sample. Returns an event when it becomes the new keyframe, else null. */
  feed(timestamp: number, thumb: Thumbnail): ChangeEvent | null {
    if (timestamp < this.lastTimestamp) this.reset();
    this.lastTimestamp = timestamp;

    const sample: Sample = {
      timestamp,
      thumb,
      hash: dHash(thumb),
      flat: thumbnailStats(thumb).std < this.minContrast,
    };
    const keyframe = this.keyframe;
    if (!keyframe) return this.accept(sample, "cut", { mad: 1, hamming: 64 }, 1);
    if (sample.flat) return null;

    const fromKeyframe = this.compare(keyframe, sample);
    const step = this.previous ? this.compare(this.previous, sample) : fromKeyframe;
    this.previous = sample;
    if (this.over(step, this.cut)) this.suddenSinceKeyframe = true;

    if (!keyframe.flat && !this.over(fromKeyframe, this.drift)) {
      // Back near the keyframe (e.g. a brief flash or cutaway): forget the sudden step.
      this.suddenSinceKeyframe = false;
      return null;
    }
    if (timestamp - keyframe.timestamp < this.minInterval) return null;

    const score = Math.max(
      fromKeyframe.mad / this.cut.mad,
      fromKeyframe.hamming / this.cut.hamming,
    );
    // Leaving a blank keyframe (black intro, fade-in) is always a new shot.
    if (keyframe.flat) return this.accept(sample, "cut", fromKeyframe, Math.max(1, score));
    return this.accept(sample, this.suddenSinceKeyframe ? "cut" : "drift", fromKeyframe, score);
  }

  private compare(a: Sample, b: Sample): Difference {
    return { mad: contrastDiff(a.thumb, b.thumb), hamming: hamming(a.hash, b.hash) };
  }

  private over(diff: Difference, limit: ChangeThresholds): boolean {
    return diff.mad >= limit.mad || diff.hamming >= limit.hamming;
  }

  private accept(sample: Sample, kind: ChangeKind, diff: Difference, score: number): ChangeEvent {
    this.keyframe = sample;
    this.previous = sample;
    this.suddenSinceKeyframe = false;
    return { timestamp: sample.timestamp, kind, score, mad: diff.mad, hamming: diff.hamming };
  }
}

/** The fields keyframe selection needs; extra fields (e.g. the saved JPEG) are passed through. */
export interface KeyframeRef {
  timestamp: number;
  kind: ChangeKind;
  score: number;
}

export interface KeyframeSelectionOptions {
  /** Only keyframes after this time (the previous described point) are candidates. */
  since?: number;
  /** Maximum keyframes to return. Default 4 (live); offline batches can send up to 8. */
  max?: number;
}

export const DEFAULT_KEYFRAMES_PER_GAP = 4;

/**
 * Picks up to `max` keyframes to describe in an upcoming gap, in chronological order.
 * Candidates are keyframes in `(since, gap.end]`. When there are too many, the last keyframe at or
 * before the gap start (what is on screen when narration begins) is always kept, and the rest are
 * ranked cuts first, then by score, then most recent. Returns [] when nothing changed since `since`.
 */
export function selectKeyframesForGap<T extends KeyframeRef>(
  keyframes: readonly T[],
  gap: Pick<Gap, "start" | "end">,
  options: KeyframeSelectionOptions = {},
): T[] {
  const { since = Number.NEGATIVE_INFINITY, max = DEFAULT_KEYFRAMES_PER_GAP } = options;
  const limit = Math.max(0, Math.floor(max));
  const chronological = (list: T[]) =>
    list
      .map((k, i) => ({ k, i }))
      .sort((a, b) => a.k.timestamp - b.k.timestamp || a.i - b.i)
      .map(({ k }) => k);

  const candidates = chronological(
    keyframes.filter((k) => k.timestamp > since && k.timestamp <= gap.end),
  );
  if (candidates.length <= limit) return candidates;
  if (limit === 0) return [];

  const onScreen = candidates.findLast((k) => k.timestamp <= gap.start);
  const ranked = candidates
    .filter((k) => k !== onScreen)
    .sort(
      (a, b) =>
        Number(b.kind === "cut") - Number(a.kind === "cut") ||
        b.score - a.score ||
        b.timestamp - a.timestamp,
    );
  const picked = onScreen ? [onScreen, ...ranked.slice(0, limit - 1)] : ranked.slice(0, limit);
  const chosen = new Set(picked);
  return candidates.filter((k) => chosen.has(k));
}
