import type { CaptionCue, Gap } from "@btl/core";
import { describe, expect, it } from "vitest";
import { normalizeNarrationSettings } from "../lib/narrate/settings.ts";
import {
  lineSpeechEnd,
  MAX_CHANGE_AGE_SECONDS,
  pauseBoundary,
  SmartPauseTrigger,
  upcomingGap,
} from "../lib/narrate/smart-pause.ts";

const gap = (start: number, end: number): Gap => ({
  id: `g${start * 1000}`,
  start,
  end,
  maxWords: Math.floor((end - start) * 2.5),
});
const line = (start: number, end: number, text = "and then we add the onions"): CaptionCue => ({
  start,
  end,
  text,
});
const pause = (text = "Slide: Step 2, dice the onions.") => ({ needed: true, afterFrame: 0, text });
const NO = { needed: false, afterFrame: -1, text: "" };

describe("upcomingGap", () => {
  it("finds a gap of ≥ 2 s starting within 8 s, or the rest of a running one", () => {
    expect(upcomingGap([gap(18.5, 21)], 10)).toBeUndefined(); // starts in 8.5 s
    expect(upcomingGap([gap(18.5, 21)], 10, 9)?.id).toBe("g18500");
    expect(upcomingGap([gap(15, 16.5)], 10)).toBeUndefined(); // only 1.5 s
    expect(upcomingGap([gap(15, 18)], 10)?.id).toBe("g15000");
    expect(upcomingGap([gap(8, 13)], 10)?.id).toBe("g8000"); // 3 s left
    expect(upcomingGap([gap(8, 11.5)], 10)).toBeUndefined(); // 1.5 s left
  });
});

describe("pauseBoundary", () => {
  it("waits for the end of the line being spoken", () => {
    expect(pauseBoundary([line(10, 13), line(13.2, 16)], 11)).toBe(13);
  });

  it("pauses now between lines and ignores non-speech cues", () => {
    expect(pauseBoundary([line(10, 13), line(14, 16)], 13.5)).toBe(13.5);
    expect(pauseBoundary([line(10, 20, "[Music]")], 12)).toBe(12);
  });

  it("uses word timings: the last word's end or the next line's first word", () => {
    const words = (start: number, n: number) =>
      Array.from({ length: n }, (_, i) => ({ start: start + i * 0.4, text: `w${i}` }));
    // ASR lines stay on screen while the next one rolls in.
    const a: CaptionCue = { start: 10, end: 16, text: "w0 w1 w2 w3", words: words(10, 4) };
    const b: CaptionCue = { start: 11.5, end: 18, text: "w0 w1 w2", words: words(11.5, 3) };
    expect(lineSpeechEnd(a)).toBeCloseTo(12, 6); // last word 11.2 + 0.8
    expect(lineSpeechEnd(a, 11.5)).toBe(11.5);
    expect(pauseBoundary([a, b], 10.5)).toBe(11.5);
  });

  it("picks the earliest end when lines overlap", () => {
    expect(pauseBoundary([line(10, 15), line(11, 12.5)], 12)).toBe(12.5);
  });

  it("pauses a very long line at the next word start instead of mid-word", () => {
    const long: CaptionCue = {
      start: 10,
      end: 25,
      text: "a long monologue",
      words: [
        { start: 10, text: "a" },
        { start: 12.3, text: "long" },
        { start: 24.5, text: "monologue" },
      ],
    };
    expect(pauseBoundary([long], 11)).toBe(12.3);
    expect(pauseBoundary([line(10, 25)], 11)).toBe(25); // no word timings: the line end
  });
});

function trigger(mode: "essential" | "learning" = "essential") {
  const t = new SmartPauseTrigger();
  t.setMode(mode);
  return t;
}

describe("SmartPauseTrigger", () => {
  const talk = [line(0, 30), line(30, 60)]; // no gaps at all
  const cut = (time: number) => ({ time, kind: "cut" as const, score: 2 });

  it("checks an unnarrated cut with no gap ahead, then pauses at the line end", () => {
    const t = trigger();
    const check = t.onChange(cut(12), []);
    expect(check).toMatchObject({ changeTime: 12, kind: "cut" });
    expect(t.onCheckResult(check?.id ?? 0, pause(), 14, [line(10, 16)])).toBe(true);
    expect(t.dueIn(14)).toBeCloseTo(1.95, 6);
    expect(t.tick(15)).toBeNull();
    expect(t.tick(15.96)).toMatchObject({ text: "Slide: Step 2, dice the onions.", at: 16 });
    expect(t.candidate).toBeNull();
  });

  it("leaves the change to the normal pipeline when a gap of ≥ 2 s is coming", () => {
    const t = trigger();
    expect(t.onChange(cut(12), [gap(18, 21)])).toBeNull();
    expect(t.onChange(cut(12), [gap(25, 30)])).not.toBeNull();
  });

  it("looks 10 s ahead for a gap in essential mode, 8 s in learning", () => {
    expect(trigger().onChange(cut(12), [gap(21.5, 24)])).toBeNull();
    expect(trigger("learning").onChange(cut(12), [gap(21.5, 24)])).not.toBeNull();
    expect(trigger().onDescribePause(pause(), 12, 13, [], [gap(21.5, 24)])).toBe(false);
  });

  it("needs a cut-sized change in essential mode, not a cut back to a similar shot", () => {
    const similar = { time: 12, kind: "cut" as const, score: 0.8 };
    expect(trigger().onChange(similar, [])).toBeNull();
    expect(trigger().onChange({ ...similar, score: 1 }, [])).not.toBeNull();
    expect(trigger("learning").onChange(similar, [])).not.toBeNull();
  });

  it("drops the pause when the model says no, or the call failed", () => {
    const t = trigger();
    const a = t.onChange(cut(12), []);
    expect(t.onCheckResult(a?.id ?? 0, NO, 14, talk)).toBe(false);
    const b = t.onChange(cut(40), []);
    expect(t.onCheckResult(b?.id ?? 0, null, 41, talk)).toBe(false);
    expect(t.candidate).toBeNull();
  });

  it("needs a cut in essential mode; learning also takes sizeable drift", () => {
    const drift = { time: 12, kind: "drift" as const, score: 0.8 };
    expect(trigger().onChange(drift, [])).toBeNull();
    expect(trigger("learning").onChange(drift, [])).not.toBeNull();
    expect(trigger("learning").onChange({ ...drift, score: 0.45 }, [])).toBeNull();
    const off = trigger();
    off.setMode("off");
    expect(off.onChange(cut(12), [])).toBeNull();
  });

  it("rate-limits pauses: one per 20 s in essential, one per 10 s in learning", () => {
    for (const [mode, interval] of [
      ["essential", 20],
      ["learning", 10],
    ] as const) {
      const t = trigger(mode);
      const first = t.onChange(cut(10), []);
      t.onCheckResult(first?.id ?? 0, pause(), 11, []);
      expect(t.tick(11)).not.toBeNull(); // paused at 11
      expect(t.onChange(cut(11 + interval - 1), [])).toBeNull();
      expect(t.onChange(cut(11 + interval), [])).not.toBeNull();
    }
  });

  it("spaces out checks even when the model said no", () => {
    const t = trigger();
    const a = t.onChange(cut(10), []);
    t.onCheckResult(a?.id ?? 0, NO, 11, talk);
    expect(t.onChange(cut(15), [])).toBeNull();
    expect(t.onChange(cut(20), [])).not.toBeNull();
  });

  it("keeps one candidate at a time and ignores answers for other checks", () => {
    const t = trigger();
    const a = t.onChange(cut(10), []);
    expect(t.onChange(cut(30), [])).toBeNull();
    expect(t.onCheckResult((a?.id ?? 0) + 99, pause(), 11, talk)).toBe(false);
    expect(t.candidate).toMatchObject({ status: "checking" });
  });

  it("uses the pause output of a regular describe call, superseding a check", () => {
    const t = trigger();
    const check = t.onChange(cut(10), []);
    expect(t.onDescribePause(pause("A new slide: Results."), 10.5, 11, [line(10, 12)], [])).toBe(
      true,
    );
    expect(t.onCheckResult(check?.id ?? 0, pause(), 11.5, talk)).toBe(false);
    expect(t.tick(11.96)).toMatchObject({ text: "A new slide: Results.", source: "describe" });
    expect(t.onDescribePause(NO, 12, 12, talk, [])).toBe(false);
  });

  it("ignores a describe call's pause when a gap can narrate it", () => {
    const t = trigger();
    expect(t.onDescribePause(pause(), 10, 11, talk, [gap(14, 18)])).toBe(false);
    expect(t.candidate).toBeNull();
  });

  it("drops the pause when narration starts after the change", () => {
    const t = trigger();
    const a = t.onChange(cut(10), []);
    t.onCheckResult(a?.id ?? 0, pause(), 11, [line(10, 14)]);
    t.noteNarrated(9); // started before the change: still unnarrated
    expect(t.candidate).not.toBeNull();
    t.noteNarrated(12);
    expect(t.tick(14)).toBeNull();
    expect(t.candidate).toBeNull();
  });

  it("cancels on seek and gives up on changes older than 15 s", () => {
    const t = trigger();
    const a = t.onChange(cut(10), []);
    t.onCheckResult(a?.id ?? 0, pause(), 11, [line(10, 40)]);
    t.seek();
    expect(t.tick(40)).toBeNull();

    const b = trigger();
    const c = b.onChange(cut(10), []);
    // The answer came too late to be worth a pause.
    expect(b.onCheckResult(c?.id ?? 0, pause(), 10 + MAX_CHANGE_AGE_SECONDS + 1, [])).toBe(false);
    // A line too long to wait for.
    const d = b.onChange(cut(60), []);
    b.onCheckResult(d?.id ?? 0, pause(), 61, [line(55, 90)]);
    expect(b.tick(60 + MAX_CHANGE_AGE_SECONDS + 0.1)).toBeNull();
    expect(b.candidate).toBeNull();
  });

  it("waits while something is being spoken", () => {
    const t = trigger();
    const a = t.onChange(cut(10), []);
    t.onCheckResult(a?.id ?? 0, pause(), 11, []);
    expect(t.tick(11, true)).toBeNull();
    expect(t.tick(11.5)).not.toBeNull();
  });
});

describe("smartPause setting", () => {
  it("defaults to essential and rejects unknown values", () => {
    expect(normalizeNarrationSettings({ smartPause: "learning" }).smartPause).toBe("learning");
    expect(normalizeNarrationSettings({ smartPause: "always" }).smartPause).toBe("essential");
  });
});
