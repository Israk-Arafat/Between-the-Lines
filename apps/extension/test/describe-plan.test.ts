import type { Gap, KeyframeRef } from "@btl/core";
import { describe, expect, it } from "vitest";
import {
  captionContext,
  leadMediaSeconds,
  nextDescribeCall,
  pushRecentCues,
  splitLongGaps,
} from "../lib/describe/plan.ts";

const gap = (start: number, end: number, maxWords = 6): Gap => ({
  id: `g${Math.round(start * 1000)}`,
  start,
  end,
  maxWords,
});
const kf = (timestamp: number, kind: "cut" | "drift" = "cut"): KeyframeRef => ({
  timestamp,
  kind,
  score: kind === "cut" ? 1 : 0.5,
});

function next(
  overrides: Partial<Parameters<typeof nextDescribeCall<KeyframeRef>>[0]> & { currentTime: number },
) {
  return nextDescribeCall({
    gaps: [gap(10, 14), gap(20, 24)],
    keyframes: [kf(1), kf(5)],
    playbackRate: 1,
    isDone: () => false,
    pending: new Set(),
    since: Number.NEGATIVE_INFINITY,
    ...overrides,
  });
}

describe("nextDescribeCall", () => {
  it("waits until the next gap is within the 4 s lead", () => {
    expect(next({ currentTime: 5.9 })).toBeNull();
    const call = next({ currentTime: 6 });
    expect(call?.gaps.map((g) => g.id)).toEqual(["g10000"]);
    expect(call?.keyframes.map((k) => k.timestamp)).toEqual([1, 5]);
  });

  it("scales the lead with playback rate", () => {
    expect(leadMediaSeconds(2)).toBe(8);
    expect(next({ currentTime: 2, playbackRate: 2 })).not.toBeNull();
    expect(next({ currentTime: 2, playbackRate: 1 })).toBeNull();
    expect(leadMediaSeconds(Number.NaN)).toBe(4);
  });

  it("chunks gaps that start within the window into one call, at most 4", () => {
    const gaps = [
      gap(10, 12),
      gap(13, 15),
      gap(15.5, 17),
      gap(16, 18),
      gap(16.5, 18.5),
      gap(30, 33),
    ];
    const call = next({ gaps, currentTime: 7 });
    expect(call?.gaps.map((g) => g.start)).toEqual([10, 13, 15.5, 16]);
  });

  it("only sends keyframes after the last described point and up to now", () => {
    const keyframes = [kf(1), kf(5), kf(7), kf(9)];
    const call = next({ keyframes, currentTime: 7, since: 5 });
    expect(call?.keyframes.map((k) => k.timestamp)).toEqual([7]);
  });

  it("skips the call when nothing changed on screen since the last one", () => {
    expect(next({ currentTime: 7, since: 6 })).toBeNull();
  });

  it("caps frames at 4 and keeps the one on screen at the gap start", () => {
    const keyframes = [kf(1), kf(2, "drift"), kf(3), kf(4, "drift"), kf(5), kf(6, "drift")];
    const call = next({ keyframes, currentTime: 7 });
    expect(call?.keyframes).toHaveLength(4);
    expect(call?.keyframes.at(-1)?.timestamp).toBe(6);
  });

  it("ignores done, pending and nearly-over gaps", () => {
    const gaps = [gap(4, 6), gap(10, 14), gap(12, 16)];
    // g4000 has 0.5 s left at t=5.5; g10000 is done; g12000 is pending → nothing to request.
    const none = next({
      gaps,
      currentTime: 5.5,
      isDone: (g) => g.id === "g10000",
      pending: new Set(["g12000"]),
    });
    expect(none).toBeNull();
    const call = next({ gaps, currentTime: 9, isDone: (g) => g.id === "g10000" });
    expect(call?.gaps.map((g) => g.id)).toEqual(["g12000"]);
  });

  it("requests a gap already under way while enough of it is left", () => {
    expect(next({ currentTime: 11 })?.gaps[0]?.id).toBe("g10000");
    expect(next({ currentTime: 12.6 })).toBeNull();
  });

  it("skips gaps with a zero word budget", () => {
    expect(next({ gaps: [gap(10, 11.6, 0)], currentTime: 8 })).toBeNull();
  });
});

describe("splitLongGaps (mirrors batch)", () => {
  it("splits long silences evenly into stable g<startMs> pieces", () => {
    const pieces = splitLongGaps([gap(0, 30, 70)]);
    expect(pieces.map((p) => [p.id, p.start, p.end])).toEqual([
      ["g0", 0, 10],
      ["g10000", 10, 20],
      ["g20000", 20, 30],
    ]);
    expect(pieces.every((p) => p.maxWords <= 24)).toBe(true);
    expect(splitLongGaps([gap(0, 30, 70)])).toEqual(pieces);
  });

  it("leaves short gaps alone", () => {
    const short = [gap(1, 5)];
    expect(splitLongGaps(short)).toEqual(short);
  });
});

describe("context helpers", () => {
  it("builds caption context around the call", () => {
    const cues = [
      { start: 0, end: 2, text: "too early" },
      { start: 30, end: 32, text: "Hello  there" },
      { start: 70, end: 72, text: "too late" },
    ];
    expect(captionContext(cues, 20, 50)).toBe("[0:30] Hello there");
  });

  it("keeps the last five recent cues", () => {
    const recent = pushRecentCues(["a", "b", "c", "d"], ["e", "f"]);
    expect(recent).toEqual(["b", "c", "d", "e", "f"]);
  });
});
