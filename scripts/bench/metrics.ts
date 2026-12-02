/** Pure benchmark metrics: timing, coverage, latency and judge agreement. Unit-tested. */
import { countWords, WORDS_PER_SECOND } from "@btl/core";
import type { BenchCue, BenchWindow, Verdict } from "./types.ts";

/** Estimated speech time of a cue at the narrator's 2.5 words per second (rate 1.0). */
export function spokenSeconds(text: string, rate = 1): number {
  return countWords(text) / (WORDS_PER_SECOND * rate);
}

/** Nearest-rank percentile (`p` in 0–100); NaN for no values. */
export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return Number.NaN;
  const sorted = values.slice().sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank - 1))] as number;
}

/**
 * Talk-over: the cue's speech runs past its gap's end by more than the gap's 0.2 s padding.
 * `speechSeconds` defaults to the 2.5 words/s estimate; pass a measured TTS duration instead.
 */
export function talksOver(
  cue: Pick<BenchCue, "start" | "end" | "text">,
  speechSeconds = spokenSeconds(cue.text),
  toleranceSeconds = 0.2,
): boolean {
  return cue.start + speechSeconds > cue.end + toleranceSeconds;
}

/**
 * Gap coverage: narrated seconds over usable gap seconds where the picture changed. A cue counts
 * for at most its window's length. Extended windows are left out (the player pauses for them).
 */
export function gapCoverage(
  windows: readonly BenchWindow[],
  cues: readonly BenchCue[],
): { usableSeconds: number; narratedSeconds: number; share: number; windowsNarrated: number } {
  const usable = windows.filter((w) => w.changed && !w.extended);
  const ids = new Set(usable.map((w) => w.id));
  const narrated = cues.filter((c) => ids.has(c.gapId));
  const usableSeconds = usable.reduce((s, w) => s + (w.end - w.start), 0);
  const narratedSeconds = narrated.reduce(
    (s, c) => s + Math.min(c.end - c.start, spokenSeconds(c.text)),
    0,
  );
  return {
    usableSeconds,
    narratedSeconds,
    share: usableSeconds > 0 ? narratedSeconds / usableSeconds : 0,
    windowsNarrated: usable.length > 0 ? narrated.length / usable.length : 0,
  };
}

/**
 * Signed timing error of a cue against the judge's evidence frames (those showing what it
 * describes). Negative (early): the judge flagged `not_yet_on_screen`, by how long after the cue's
 * speech ends the first such frame comes. Positive (late): flagged `already_gone`, by how long
 * before the cue starts the last such frame was. Otherwise 0 when a frame falls while the cue is
 * spoken, else the signed distance to the nearest one. Undefined with no evidence frames.
 */
export function timingOffset(
  evidence: readonly number[],
  start: number,
  speechSeconds: number,
  issues: readonly string[] = [],
): number | undefined {
  if (evidence.length === 0) return undefined;
  const end = start + speechSeconds;
  const after = evidence.filter((t) => t > end);
  if (issues.includes("not_yet_on_screen") && after.length > 0) return -(Math.min(...after) - end);
  const before = evidence.filter((t) => t < start);
  if (issues.includes("already_gone") && before.length > 0) return start - Math.max(...before);
  let best: number | undefined;
  for (const t of evidence) {
    const offset = t < start ? start - t : t > end ? -(t - end) : 0;
    if (best === undefined || Math.abs(offset) < Math.abs(best)) best = offset;
  }
  return best;
}

/** Issues that are about when a cue is spoken rather than what it says. */
export const TIMING_ISSUES = ["not_yet_on_screen", "already_gone"];

/** A cue whose content is right: graded correct, or wrong only in timing. */
export function contentCorrect(grade: { verdict: Verdict; issues: readonly string[] }): boolean {
  return (
    grade.verdict === "correct" ||
    (grade.verdict === "partly_wrong" &&
      grade.issues.length > 0 &&
      grade.issues.every((i) => TIMING_ISSUES.includes(i)))
  );
}

/** 95% Wilson score interval of a proportion. */
export function wilson(p: number, n: number, z = 1.96): [number, number] {
  if (n === 0) return [0, 1];
  const denom = 1 + (z * z) / n;
  const center = (p + (z * z) / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom;
  return [Math.max(0, center - half), Math.min(1, center + half)];
}

export interface TimingSummary {
  n: number;
  medianAbs: number;
  p90Abs: number;
  /** Share of cues more than `threshold` seconds off either way. */
  over: number;
  late: number;
  early: number;
}

export function summarizeTiming(offsets: readonly number[], threshold = 2): TimingSummary {
  const abs = offsets.map(Math.abs);
  const share = (pred: (o: number) => boolean) =>
    offsets.length ? offsets.filter(pred).length / offsets.length : 0;
  return {
    n: offsets.length,
    medianAbs: percentile(abs, 50),
    p90Abs: percentile(abs, 90),
    over: share((o) => Math.abs(o) > threshold),
    late: share((o) => o > threshold),
    early: share((o) => o < -threshold),
  };
}

/**
 * How far the describer's input frames reach past the cue's speech (`ahead`, the room it had to
 * describe things not on screen yet) and before its start (`behind`). Seconds, never negative.
 */
export function frameReach(
  frames: readonly number[],
  start: number,
  speechSeconds: number,
): { ahead: number; behind: number } {
  if (frames.length === 0) return { ahead: 0, behind: 0 };
  return {
    ahead: Math.max(0, Math.max(...frames) - (start + speechSeconds)),
    behind: Math.max(0, start - Math.min(...frames)),
  };
}

export function verdictShares(verdicts: readonly Verdict[]): Record<Verdict, number> {
  const n = verdicts.length || 1;
  const count = (v: Verdict) => verdicts.filter((x) => x === v).length / n;
  return {
    correct: count("correct"),
    partly_wrong: count("partly_wrong"),
    invented: count("invented"),
  };
}

/** Raw agreement and Cohen's kappa between two raters over the same items. */
export function agreement(pairs: readonly { a: Verdict; b: Verdict }[]): {
  n: number;
  agree: number;
  kappa: number;
} {
  const n = pairs.length;
  if (n === 0) return { n, agree: Number.NaN, kappa: Number.NaN };
  const labels: Verdict[] = ["correct", "partly_wrong", "invented"];
  const agree = pairs.filter((p) => p.a === p.b).length / n;
  const expected = labels.reduce(
    (s, l) =>
      s + (pairs.filter((p) => p.a === l).length / n) * (pairs.filter((p) => p.b === l).length / n),
    0,
  );
  const kappa = expected === 1 ? 1 : (agree - expected) / (1 - expected);
  return { n, agree, kappa };
}
