import { describe, expect, it } from "vitest";
import {
  fitsRemaining,
  type NarrationCue,
  NarrationPlanner,
  type PlaybackInput,
  speechSeconds,
} from "../lib/narrate/timing.ts";

const words = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(" ");
const cue = (
  start: number,
  end: number,
  wordCount = 5,
  extra: Partial<NarrationCue> = {},
): NarrationCue => ({
  gapId: `g${Math.round(start * 1000)}`,
  start,
  end,
  text: words(wordCount),
  priority: "essential",
  ...extra,
});
const at = (time: number, extra: Partial<PlaybackInput> = {}): PlaybackInput => ({
  time,
  playbackRate: 1,
  rate: 1,
  busy: false,
  ...extra,
});
const summary = (decisions: ReturnType<NarrationPlanner["tick"]>) =>
  decisions.map((d) => `${d.action}:${d.cue.gapId}`);

/** Plays from `from` to `to` in 0.1 s ticks, collecting decisions. */
function play(planner: NarrationPlanner, from: number, to: number, extra = {}) {
  const out: string[] = [];
  for (let t = from; t <= to + 1e-9; t = Math.round((t + 0.1) * 10) / 10) {
    out.push(...summary(planner.tick(at(t, extra))));
  }
  return out;
}

describe("speechSeconds", () => {
  it("uses the word rule, or characters and pauses when that is longer", () => {
    // 8 words = 3.2 s by the word rule; 50 characters at 15/s is longer.
    expect(speechSeconds("A huge rocket's engines ignite with bright flames.", 1)).toBeCloseTo(
      50 / 15,
      2,
    );
    // Colons and sentence breaks add pauses; the final period doesn't.
    const text = "Text: 40 YEARS LATER. A ruined, dark interior with glowing portals.";
    expect(speechSeconds(text, 1)).toBeCloseTo(text.length / 15 + 1 + 0.5 + 0.25, 2);
    // Many short words: the word rule wins, scaled by the rate.
    expect(speechSeconds("a b c d e f g h i j", 1.25)).toBeCloseTo(4 / 1.25, 5);
  });
});

describe("fitsRemaining", () => {
  it("uses 2.5 words/s × rate against the time left plus the gap's trailing padding", () => {
    const c = cue(10, 14, 10); // 10 words = 4 s at 1×
    expect(fitsRemaining(c, 10, { rate: 1, playbackRate: 1 })).toBe(true);
    expect(fitsRemaining(c, 10.2, { rate: 1, playbackRate: 1 })).toBe(true); // padding
    expect(fitsRemaining(c, 10.3, { rate: 1, playbackRate: 1 })).toBe(false);
    expect(fitsRemaining(c, 11, { rate: 1.4, playbackRate: 1 })).toBe(true); // 2.86 s ≤ 3.2 s
  });

  it("scales the time left by the playback rate", () => {
    const c = cue(10, 14, 10);
    expect(fitsRemaining(c, 10, { rate: 1, playbackRate: 1.25 })).toBe(false); // 3.36 s left
    expect(fitsRemaining(c, 10, { rate: 1.4, playbackRate: 1.25 })).toBe(true); // 2.86 s
  });

  it("stretches the estimate by the voice calibration", () => {
    const c = cue(10, 14, 8); // 3.2 s at 2.5 words/s
    expect(fitsRemaining(c, 10, { rate: 1, playbackRate: 1 })).toBe(true);
    expect(fitsRemaining(c, 10, { rate: 1, playbackRate: 1, speechFactor: 1.4 })).toBe(false);
  });
});

describe("NarrationPlanner", () => {
  it("speaks each cue once when playback reaches its gap", () => {
    const p = new NarrationPlanner();
    p.setCues([cue(1, 4), cue(6, 9)], 0);
    expect(play(p, 0, 10)).toEqual(["speak:g1000", "speak:g6000"]);
    expect(play(p, 10.1, 12)).toEqual([]);
  });

  it("speaks a late cue only if the rest of its gap fits it", () => {
    const p = new NarrationPlanner();
    p.tick(at(5));
    // Arrives 1 s into a 4 s gap: 5 words = 2 s fits in 3.2 s.
    p.setCues([cue(4, 8, 5)], 5);
    expect(summary(p.tick(at(5)))).toEqual(["speak:g4000"]);

    const q = new NarrationPlanner();
    q.tick(at(6.5));
    // 2.5 s into the gap: 1.7 s left, 2 s of speech → skipped, and never spoken afterwards.
    q.setCues([cue(4, 8, 5)], 6.5);
    expect(summary(q.tick(at(6.5)))).toEqual(["skipped-late:g4000"]);
    expect(play(q, 6.6, 9)).toEqual([]);
  });

  it("logs a live cue that arrives after its gap ended, but not an old cached one", () => {
    const p = new NarrationPlanner();
    p.tick(at(20));
    p.setCues([cue(4, 8, 5, { source: "live" }), cue(10, 14, 5, { source: "cache" })], 20);
    expect(summary(p.tick(at(20.1)))).toEqual(["skipped-late:g4000"]);
  });

  it("defers a cue due during speech, then skips it as overlap if it no longer fits", () => {
    const p = new NarrationPlanner();
    p.setCues([cue(10, 13, 5), cue(13, 15, 4)], 0);
    p.tick(at(9.9));
    // Something (e.g. a repeat) is still speaking when g10000 starts.
    expect(summary(p.tick(at(10, { busy: true })))).toEqual([]);
    // Free 0.5 s later: 2 s of speech still fits in 3.2 − 0.5.
    expect(summary(p.tick(at(10.5)))).toEqual(["speak:g10000"]);
    // g13000 comes due while g10000 is still speaking and stays busy past its fit.
    expect(summary(p.tick(at(13, { busy: true })))).toEqual([]);
    expect(summary(p.tick(at(13.8)))).toEqual(["skipped-overlap:g13000"]);
  });

  it("skips helpful cues above 1.5× and scales the fit by the playback rate", () => {
    const p = new NarrationPlanner();
    p.setCues([cue(1, 5, 4, { priority: "helpful" }), cue(6, 10, 4)], 0);
    expect(play(p, 0, 7, { playbackRate: 2 })).toEqual(["skipped-rate:g1000", "speak:g6000"]);

    const q = new NarrationPlanner();
    q.setCues([cue(1, 5, 10)], 0); // 4 s of speech, only 2.1 s of wall time at 2×
    expect(play(q, 0, 2, { playbackRate: 2 })).toEqual(["skipped-late:g1000"]);
  });

  it("re-speaks cues after seeking back before them, not when seeking into their gap", () => {
    const p = new NarrationPlanner();
    p.setCues([cue(1, 4), cue(6, 9)], 0);
    expect(play(p, 0, 7)).toEqual(["speak:g1000", "speak:g6000"]);
    // Rewind into the middle of g1000's gap: it was spoken, stays spoken.
    p.seek(2);
    expect(play(p, 2, 5)).toEqual([]);
    // g6000 starts after the seek target, so it is pending again.
    expect(play(p, 5.1, 7)).toEqual(["speak:g6000"]);
    // Rewind before both.
    p.seek(0.5);
    expect(play(p, 0.5, 7)).toEqual(["speak:g1000", "speak:g6000"]);
  });

  it("detects a rewind without a seek call", () => {
    const p = new NarrationPlanner();
    p.setCues([cue(1, 4)], 0);
    expect(play(p, 0, 2)).toEqual(["speak:g1000"]);
    expect(summary(p.tick(at(0.2)))).toEqual([]);
    expect(play(p, 0.3, 2)).toEqual(["speak:g1000"]);
  });

  it("drops cues passed by a forward seek silently and speaks a cue it lands in if it fits", () => {
    const p = new NarrationPlanner();
    p.setCues([cue(1, 4), cue(6, 12, 5), cue(14, 16, 5)], 0);
    p.tick(at(0));
    p.seek(7);
    // g1000 is silently dropped; g6000 has 5.2 s left for 2 s of speech.
    expect(summary(p.tick(at(7)))).toEqual(["speak:g6000"]);
    p.seek(15.5);
    // g14000: 0.7 s left for 2 s → dropped without a skipped-late entry.
    expect(play(p, 15.5, 17)).toEqual([]);
  });

  it("keeps a cue that started just before the seek target pending", () => {
    const p = new NarrationPlanner();
    p.setCues([cue(5, 9, 5)], 0);
    expect(play(p, 4.8, 6)).toEqual(["speak:g5000"]);
    p.seek(5.2);
    expect(summary(p.tick(at(5.2)))).toEqual(["speak:g5000"]);
  });

  it("provides the next saved cue again after rewinding", () => {
    const p = new NarrationPlanner();
    const cached = cue(1, 4, 5, { source: "cache" });
    p.setCues([cached, cue(6, 9)], 0);
    expect(p.nextCue(0.5)).toBe(cached);
    play(p, 0, 2);
    expect(p.nextCue(2)?.start).toBe(6);
    p.seek(0.5);
    expect(p.nextCue(0.5)).toBe(cached);
    expect(p.tick(at(0.99))).toEqual([]);
    expect(p.tick(at(cached.start))).toEqual([{ action: "speak", cue: cached }]);
  });
});
