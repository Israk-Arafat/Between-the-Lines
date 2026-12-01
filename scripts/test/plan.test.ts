import type { Gap, KeyframeRef } from "@btl/core";
import { describe, expect, it } from "vitest";
import {
  captionContext,
  DEPLOYED_API,
  framesForGap,
  LOCAL_API,
  packCalls,
  parseBatchArgs,
  parseFfmpegDuration,
  pushRecentCues,
  splitLongGaps,
} from "../lib/plan.ts";

const kf = (timestamp: number): KeyframeRef => ({ timestamp, kind: "cut", score: 1 });
const gap = (start: number, end: number, maxWords = 99): Gap => ({
  id: `g${Math.round(start * 1000)}`,
  start,
  end,
  maxWords,
});

describe("parseBatchArgs", () => {
  it("defaults to essential mode, local API, $0.10 cap", () => {
    expect(parseBatchArgs([])).toEqual({
      film: "tears-of-steel",
      mode: "essential",
      dryRun: false,
      maxCostUsd: 0.1,
      api: LOCAL_API,
      installId: "batch-tears-of-steel",
    });
  });

  it("treats a bare --api as the deployed worker", () => {
    expect(parseBatchArgs(["--api", "--dry-run"])).toMatchObject({
      api: DEPLOYED_API,
      dryRun: true,
    });
    expect(parseBatchArgs(["--api"]).api).toBe(DEPLOYED_API);
    expect(parseBatchArgs(["--api", "http://x:1/"]).api).toBe("http://x:1");
  });

  it("parses limits and rejects bad values", () => {
    expect(parseBatchArgs(["--limit-seconds", "120", "--mode", "cinematic"])).toMatchObject({
      limitSeconds: 120,
      mode: "cinematic",
    });
    expect(() => parseBatchArgs(["--mode", "loud"])).toThrow(/--mode/);
    expect(() => parseBatchArgs(["--max-cost", "0"])).toThrow(/--max-cost/);
    expect(() => parseBatchArgs(["--install-id", "x"])).toThrow(/--install-id/);
  });
});

describe("parseFfmpegDuration", () => {
  it("reads the duration from ffmpeg's banner", () => {
    expect(parseFfmpegDuration("  Duration: 00:12:14.13, start: 0.000000")).toBeCloseTo(734.13);
    expect(() => parseFfmpegDuration("no input")).toThrow();
  });
});

describe("splitLongGaps", () => {
  it("leaves short gaps untouched", () => {
    const g = gap(1, 10, 5);
    expect(splitLongGaps([g], [])).toEqual([g]);
  });

  it("splits evenly when there are no cuts, never below the minimum", () => {
    const pieces = splitLongGaps([gap(0.2, 25)], []);
    expect(pieces.map((p) => [p.start, p.end])).toEqual([
      [0.2, 8.467],
      [8.467, 16.734],
      [16.734, 25],
    ]);
    expect(pieces[0]?.id).toBe("g200");
    expect(pieces.map((p) => p.maxWords)).toEqual([19, 19, 19]);
  });

  it("starts pieces just before the cut nearest 3/4 of the window", () => {
    const pieces = splitLongGaps([gap(0, 20)], [2, 7, 9.5, 11]);
    expect(pieces.map((p) => p.start)).toEqual([0, 9.49]);
    // The cut keyframe at 9.5 falls in (since = 9.49, end], i.e. in the piece it opens.
    expect(pieces[1]?.id).toBe("g9490");
  });

  it("never gives a piece more words than the original gap", () => {
    const pieces = splitLongGaps([gap(0, 30, 10)], []);
    expect(pieces.every((p) => p.maxWords <= 10)).toBe(true);
  });
});

describe("framesForGap", () => {
  it("sends about one frame per 2.5 s, between 2 and 8", () => {
    expect(framesForGap({ start: 0, end: 2 })).toBe(2);
    expect(framesForGap({ start: 0, end: 12 })).toBe(5);
    expect(framesForGap({ start: 0, end: 60 })).toBe(8);
  });
});

describe("packCalls", () => {
  it("packs in order up to the frame and gap limits", () => {
    const planned = [
      { gap: gap(0, 3), keyframes: [kf(0), kf(1)] },
      { gap: gap(5, 8), keyframes: [kf(4), kf(6), kf(7)] },
      { gap: gap(10, 13), keyframes: [kf(9), kf(11), kf(12), kf(12.5)] },
      { gap: gap(15, 18), keyframes: [kf(14)] },
    ];
    const calls = packCalls(planned, { maxFrames: 8, maxGaps: 3 });
    expect(calls.map((c) => c.map((p) => p.gap.id))).toEqual([
      ["g0", "g5000"],
      ["g10000", "g15000"],
    ]);
    expect(packCalls(planned, { maxFrames: 20, maxGaps: 2 })).toHaveLength(2);
  });

  it("counts a keyframe shared by two gaps once", () => {
    const planned = [
      { gap: gap(0, 3), keyframes: [kf(1), kf(2), kf(3), kf(4)] },
      { gap: gap(5, 8), keyframes: [kf(4), kf(5), kf(6), kf(7), kf(8)] },
    ];
    expect(packCalls(planned, { maxFrames: 8, maxGaps: 4 })).toHaveLength(1);
  });
});

describe("captionContext", () => {
  const cues = [
    { start: 5, end: 6, text: "Too early." },
    { start: 23, end: 24.5, text: "You're a jerk,\nThom." },
    { start: 65, end: 66, text: "Later." },
  ];

  it("keeps cues overlapping the window as [m:ss] lines", () => {
    expect(captionContext(cues, 20, 70)).toBe("[0:23] You're a jerk, Thom.\n[1:05] Later.");
  });

  it("drops the oldest lines to fit", () => {
    expect(captionContext(cues, 0, 70, 20)).toBe("[1:05] Later.");
  });
});

describe("pushRecentCues", () => {
  it("keeps the last five, oldest first", () => {
    expect(pushRecentCues(["a", "b", "c", "d"], ["e", "f"])).toEqual(["b", "c", "d", "e", "f"]);
  });
});
