import { describe, expect, it } from "vitest";
import {
  agreement,
  contentCorrect,
  frameReach,
  gapCoverage,
  percentile,
  spokenSeconds,
  summarizeTiming,
  talksOver,
  timingOffset,
  wilson,
} from "../bench/metrics.ts";
import type { BenchCue, BenchWindow } from "../bench/types.ts";

const window = (id: string, start: number, end: number, extra: Partial<BenchWindow> = {}) =>
  ({
    id,
    start,
    end,
    maxWords: 10,
    extended: false,
    frames: [],
    changed: true,
    ...extra,
  }) as BenchWindow;
const cue = (gapId: string, start: number, end: number, text: string) =>
  ({ gapId, start, end, text, extended: false }) as BenchCue;

describe("talksOver", () => {
  it("allows the gap's 0.2 s padding and flags anything longer", () => {
    // 10 words at 2.5 words/s = 4 s.
    const text = "one two three four five six seven eight nine ten";
    expect(spokenSeconds(text)).toBe(4);
    expect(talksOver({ start: 10, end: 13.8, text })).toBe(false);
    expect(talksOver({ start: 10, end: 13.7, text })).toBe(true);
    expect(talksOver({ start: 10, end: 20, text }, 10.5)).toBe(true);
  });
});

describe("gapCoverage", () => {
  it("counts narrated seconds in changed, non-extended windows only, capped at the window", () => {
    const windows = [
      window("g1", 0, 4),
      window("g2", 10, 14),
      window("g3", 20, 24, { changed: false }),
      window("g4", 30, 31, { extended: true }),
    ];
    const cues = [
      cue("g1", 0, 4, "one two three four five"), // 2 s
      cue("g4", 30, 31, "one two three four five six seven eight nine ten"),
    ];
    const cov = gapCoverage(windows, cues);
    expect(cov.usableSeconds).toBe(8);
    expect(cov.narratedSeconds).toBe(2);
    expect(cov.share).toBe(0.25);
    expect(cov.windowsNarrated).toBe(0.5);
  });
});

describe("timingOffset", () => {
  it("is 0 when an evidence frame falls while the cue is spoken", () => {
    expect(timingOffset([9, 11, 20], 10, 2)).toBe(0);
  });
  it("measures how early a cue flagged not_yet_on_screen was", () => {
    expect(timingOffset([10.5, 14, 16], 10, 2, ["not_yet_on_screen"])).toBe(-2);
  });
  it("measures how late a cue flagged already_gone was", () => {
    expect(timingOffset([4, 6, 11], 10, 2, ["already_gone"])).toBe(4);
  });
  it("uses the nearest frame without flags, and is undefined without evidence", () => {
    expect(timingOffset([7], 10, 2)).toBe(3);
    expect(timingOffset([15], 10, 2)).toBe(-3);
    expect(timingOffset([], 10, 2)).toBeUndefined();
  });
});

describe("summaries", () => {
  it("summarizes timing offsets", () => {
    const s = summarizeTiming([0, 0, -3, 1, 2.5]);
    expect(s.n).toBe(5);
    expect(s.medianAbs).toBe(1);
    expect(s.over).toBeCloseTo(0.4);
    expect(s.early).toBeCloseTo(0.2);
    expect(s.late).toBeCloseTo(0.2);
  });
  it("uses nearest-rank percentiles", () => {
    expect(percentile([5, 1, 3, 2, 4], 50)).toBe(3);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 90)).toBe(9);
    expect(percentile([], 50)).toBeNaN();
  });
  it("measures how far input frames reach past the speech", () => {
    expect(frameReach([8, 11, 17], 10, 4)).toEqual({ ahead: 3, behind: 2 });
  });
  it("counts timing-only problems as content-correct", () => {
    expect(contentCorrect({ verdict: "partly_wrong", issues: ["not_yet_on_screen"] })).toBe(true);
    expect(
      contentCorrect({ verdict: "partly_wrong", issues: ["not_yet_on_screen", "wrong_text"] }),
    ).toBe(false);
    expect(contentCorrect({ verdict: "invented", issues: [] })).toBe(false);
  });
  it("gives a Wilson interval around a proportion", () => {
    const [lo, hi] = wilson(0.7, 100);
    expect(lo).toBeCloseTo(0.604, 2);
    expect(hi).toBeCloseTo(0.781, 2);
  });
});

describe("agreement", () => {
  it("computes raw agreement and Cohen's kappa", () => {
    const pairs = [
      { a: "correct", b: "correct" },
      { a: "correct", b: "correct" },
      { a: "partly_wrong", b: "partly_wrong" },
      { a: "partly_wrong", b: "correct" },
    ] as const;
    const r = agreement(pairs);
    expect(r.n).toBe(4);
    expect(r.agree).toBe(0.75);
    // p_e = 0.5·0.75 + 0.5·0.25 = 0.5 → kappa = (0.75 − 0.5) / 0.5.
    expect(r.kappa).toBeCloseTo(0.5);
  });
});
