import { type Gap, type KeyframeRef, planGaps, wordBudget } from "@btl/core";
import { describe, expect, it } from "vitest";
import {
  captionContext,
  DEFAULT_SPLIT,
  DEPLOYED_API,
  extendedGaps,
  framesForGap,
  LOCAL_API,
  PRESETS,
  packCalls,
  parseBatchArgs,
  parseFfmpegDuration,
  pushRecentCues,
  QUALITY_SPLIT,
  spanFramesForGap,
  speakingSpanEnd,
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
  it("defaults to essential mode, quality preset, local API, $0.25 cap", () => {
    expect(parseBatchArgs([])).toEqual({
      film: "tears-of-steel",
      mode: "essential",
      preset: "quality",
      dryRun: false,
      maxCostUsd: 0.25,
      api: LOCAL_API,
      concurrency: 1,
      extended: false,
    });
    expect(parseBatchArgs(["all", "--install-id", "batch-xyz"])).toMatchObject({
      film: "all",
      installId: "batch-xyz",
    });
  });

  it("takes a new local video with optional subtitles", () => {
    expect(
      parseBatchArgs(["my-demo", "--video", "D:\\in\\demo.mp4", "--subtitles", "demo.srt"]),
    ).toMatchObject({ film: "my-demo", video: "D:\\in\\demo.mp4", subtitles: "demo.srt" });
    expect(() => parseBatchArgs(["My Demo", "--video", "x.mp4"])).toThrow(/lowercase id/);
    expect(() => parseBatchArgs(["--subtitles", "x.srt"])).toThrow(/--video/);
    expect(() => parseBatchArgs(["--preset", "best"])).toThrow(/--preset/);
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
    // 8.27 s pieces may talk for 60% of their time: floor((4.96 − 0.4) × 2.5) = 11 words.
    expect(pieces.map((p) => p.maxWords)).toEqual([11, 11, 11]);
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

  it("keeps a gap of exactly maxSeconds whole, with its full budget", () => {
    const g = gap(3, 15, wordBudget(12));
    expect(splitLongGaps([g], [9])).toEqual([g]);
  });

  describe("a film without dialogue", () => {
    const duration = 120;
    // A cut every 3.5 s, like an animated short.
    const cuts = Array.from({ length: 34 }, (_, i) => 3.5 * (i + 1));
    const [whole] = planGaps([], { duration });
    const pieces = splitLongGaps(whole ? [whole] : [], cuts);

    it("is one silence that becomes contiguous 6–12 s windows covering the film", () => {
      expect(whole).toMatchObject({ start: 0.2, end: 119.8 });
      expect(pieces[0]?.start).toBe(0.2);
      expect(pieces.at(-1)?.end).toBe(119.8);
      for (const [i, p] of pieces.entries()) {
        expect(p.end - p.start).toBeGreaterThanOrEqual(DEFAULT_SPLIT.minSeconds - 1e-9);
        expect(p.end - p.start).toBeLessThanOrEqual(DEFAULT_SPLIT.maxSeconds + 1e-9);
        if (i > 0) expect(p.start).toBe(pieces[i - 1]?.end);
      }
      expect(new Set(pieces.map((p) => p.id)).size).toBe(pieces.length);
    });

    it("starts every later window just before a cut", () => {
      for (const p of pieces.slice(1)) {
        expect(cuts.some((t) => Math.abs(t - 0.01 - p.start) < 1e-6)).toBe(true);
      }
    });

    it("leaves room for the soundtrack instead of talking wall to wall", () => {
      for (const p of pieces) {
        expect(p.maxWords).toBeLessThanOrEqual(DEFAULT_SPLIT.maxWordsPerPiece);
        expect(p.maxWords).toBeLessThanOrEqual(wordBudget((p.end - p.start) * 0.6));
        expect(p.maxWords).toBeGreaterThanOrEqual(8);
      }
      const words = pieces.reduce((s, p) => s + p.maxWords, 0);
      expect(words).toBeLessThan(wordBudget(duration) * 0.6);
    });
  });

  it("splits evenly at the cap when a long shot has no cuts", () => {
    const pieces = splitLongGaps([gap(0, 60, 149)], []);
    expect(pieces).toHaveLength(5);
    expect(pieces.every((p) => p.end - p.start === 12)).toBe(true);
    // 12 s × 60% = 7.2 s of talk would allow 17 words; the per-piece cap is 15.
    expect(pieces.every((p) => p.maxWords === 15)).toBe(true);
  });
});

describe("framesForGap", () => {
  it("sends about one frame per 2.5 s, between 2 and 8", () => {
    expect(framesForGap({ start: 0, end: 2 })).toBe(2);
    expect(framesForGap({ start: 0, end: 12 })).toBe(5);
    expect(framesForGap({ start: 0, end: 60 })).toBe(8);
  });
});

describe("spanFramesForGap (quality preset)", () => {
  const span = PRESETS.quality.span;
  if (!span) throw new Error("quality preset samples speaking spans");
  // 8 s window, 13 words ≈ 5.2 s of speech: the span ends at 10 + 5.2 + 1 = 16.2 s.
  const window = gap(10, 18, 13);

  it("samples only what is on screen while the cue is spoken", () => {
    const frames = spanFramesForGap([kf(10), kf(17.5)], window, 9, span);
    const times = frames.map((f) => f.timestamp);
    expect(times[0]).toBe(10.25);
    expect(times.at(-1)).toBe(16.2);
    expect(times).toHaveLength(span.maxFrames);
    // The cut at 17.5 s happens after the cue has been spoken; it belongs to the next window.
    expect(times.every((t) => t >= 10 && t <= speakingSpanEnd(window, 1))).toBe(true);
  });

  it("adds the last detected keyframes before the gap as lead-up", () => {
    const frames = spanFramesForGap([kf(3), kf(5), kf(7), kf(12)], window, 4, span);
    expect(frames.slice(0, 2).map((f) => f.timestamp)).toEqual([5, 7]);
  });

  it("skips a window where nothing changed since the last span", () => {
    expect(spanFramesForGap([kf(2), kf(17)], window, 2, span)).toEqual([]);
  });

  it("splits a silent film into 3.5–8 s windows", () => {
    const pieces = splitLongGaps([gap(0.2, 60, 149)], [], QUALITY_SPLIT);
    expect(pieces.every((p) => p.end - p.start <= 8 + 1e-9 && p.end - p.start >= 3.5)).toBe(true);
    // 7.45 s pieces may talk for 70%: floor((5.215 − 0.4) × 2.5) = 12 words.
    expect(pieces[0]?.maxWords).toBe(12);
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

describe("extendedGaps", () => {
  const line = (start: number, end: number, text: string) => ({ start, end, text });
  const talk = [
    line(0, 4, "Click the editor type menu."),
    line(4, 9, "Then pick the outliner"),
    line(9, 12, "from this list."),
    line(12.6, 20, "Now drag this corner."),
    line(20, 30, "It splits the area."),
    line(30, 40, "[Music]"),
  ];

  it("adds full-budget windows at sentence ends where the picture changed", () => {
    expect(
      extendedGaps(talk, [kf(2), kf(11), kf(19)], [], { ...opts, minSpacingSeconds: 5 }),
    ).toEqual([
      { id: "g4000", start: 4, end: 4.3, maxWords: 12 },
      { id: "g12000", start: 12, end: 12.6, maxWords: 12 },
      { id: "g20000", start: 20, end: 20.3, maxWords: 12 },
    ]);
  });

  it("skips sentences without a new picture, too close together or near a real gap", () => {
    expect(extendedGaps(talk, [kf(2)], [], { ...opts, minSpacingSeconds: 5 })).toHaveLength(1);
    expect(extendedGaps(talk, [kf(2), kf(11), kf(19)], [], opts)).toEqual([
      { id: "g4000", start: 4, end: 4.3, maxWords: 12 },
      { id: "g20000", start: 20, end: 20.3, maxWords: 12 },
    ]);
    expect(extendedGaps(talk, [kf(2), kf(11), kf(19)], [gap(13, 14)], opts)).toEqual([
      { id: "g30000", start: 30, end: 30.3, maxWords: 12 },
    ]);
  });

  const opts = { minSpacingSeconds: 15, maxWords: 12, minSeconds: 0.3 };
});
