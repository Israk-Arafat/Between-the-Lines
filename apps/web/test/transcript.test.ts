import { describe, expect, it } from "vitest";
import {
  buildTranscript,
  excerptCues,
  formatClock,
  formatUsd,
  spokenClock,
} from "../src/lib/transcript.ts";

describe("buildTranscript", () => {
  it("interleaves by start time, dialogue first on ties, and drops empty text", () => {
    const entries = buildTranscript(
      [
        { start: 3, end: 4, text: "Hello\nthere" },
        { start: 9, end: 10, text: "  " },
      ],
      [
        { start: 1, end: 2, text: "A door opens." },
        { start: 3, end: 5, text: "She waves." },
      ],
    );
    expect(entries.map((e) => [e.kind, e.start, e.text])).toEqual([
      ["description", 1, "A door opens."],
      ["dialogue", 3, "Hello there"],
      ["description", 3, "She waves."],
    ]);
  });
});

describe("formatting", () => {
  it("formats clock times", () => {
    expect(formatClock(5.9)).toBe("0:05");
    expect(formatClock(734.13)).toBe("12:14");
    expect(formatClock(3725)).toBe("1:02:05");
    expect(spokenClock(65)).toBe("1 minute 5 seconds");
    expect(spokenClock(0)).toBe("0 seconds");
  });

  it("shows fractions of a cent", () => {
    expect(formatUsd(0.029123)).toBe("$0.029");
    expect(formatUsd(0.00111)).toBe("$0.0011");
    expect(formatUsd(9)).toBe("$9.00");
  });
});

describe("excerptCues", () => {
  it("keeps cues starting inside the excerpt, on its clock, cut at its end", () => {
    const cues = [
      { start: 45.2, end: 49.8, text: "before" },
      { start: 53.7, end: 60.8, text: "inside" },
      { start: 73.99, end: 79.49, text: "runs past the end" },
      { start: 79.49, end: 85, text: "after" },
    ];
    expect(excerptCues(cues, 50, 77.5)).toEqual([
      { start: expect.closeTo(3.7), end: expect.closeTo(10.8), text: "inside" },
      { start: expect.closeTo(23.99), end: 27.5, text: "runs past the end" },
    ]);
  });
});
