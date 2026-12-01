import { describe, expect, it } from "vitest";
import { CueScheduler, lastStartedIndex } from "../src/lib/scheduler.ts";

const cues = [
  { id: "a", start: 5, end: 8 },
  { id: "b", start: 12, end: 14 },
  { id: "c", start: 14.5, end: 18 },
];

function play(scheduler: CueScheduler<(typeof cues)[number]>, times: number[]) {
  return times.map((t) => scheduler.update(t)?.id ?? null);
}

describe("CueScheduler", () => {
  it("fires each cue once as playback crosses its start", () => {
    const s = new CueScheduler(cues);
    expect(play(s, [0, 4.9, 5.1, 5.3, 7, 12.05, 13, 14.6, 15])).toEqual([
      null,
      null,
      "a",
      null,
      null,
      "b",
      null,
      "c",
      null,
    ]);
  });

  it("does not speak cues skipped over by a forward seek", () => {
    const s = new CueScheduler(cues);
    expect(play(s, [0, 13, 13.2, 14.6])).toEqual([null, null, null, "c"]);
  });

  it("speaks a cue that started just before the seek target", () => {
    const s = new CueScheduler(cues);
    expect(play(s, [0, 5.2])).toEqual([null, "a"]);
  });

  it("re-arms cues after seeking backwards", () => {
    const s = new CueScheduler(cues);
    expect(play(s, [4.9, 5.1, 7, 4.5, 5.05])).toEqual([null, "a", null, null, "a"]);
  });

  it("returns only the newest live cue when a slow tick passes several", () => {
    const s = new CueScheduler([
      { id: "x", start: 1, end: 1.5 },
      { id: "y", start: 2, end: 4 },
    ]);
    expect(play(s, [0.9, 2.2])).toEqual([null, "y"]);
  });

  it("skips a cue whose window already ended", () => {
    const s = new CueScheduler([{ id: "x", start: 1, end: 1.2 }]);
    expect(play(s, [0.5, 1.4])).toEqual([null, null]);
  });

  it("sorts unsorted input", () => {
    const s = new CueScheduler([cues[2], cues[0], cues[1]].filter((c) => c !== undefined));
    expect(play(s, [4.9, 5.1])).toEqual([null, "a"]);
  });
});

describe("lastStartedIndex", () => {
  it("finds the last cue that has started", () => {
    expect(lastStartedIndex(cues, 0)).toBe(-1);
    expect(lastStartedIndex(cues, 5)).toBe(0);
    expect(lastStartedIndex(cues, 13)).toBe(1);
    expect(lastStartedIndex(cues, 100)).toBe(2);
  });
});
