import { describe, expect, it } from "vitest";
import { parseSubtitles } from "../src/gaps.ts";
import { escapeCueText, formatTimestamp, toWebVtt } from "../src/vtt.ts";

describe("formatTimestamp", () => {
  it("formats hh:mm:ss.mmm, carrying rounded milliseconds", () => {
    expect(formatTimestamp(0)).toBe("00:00:00.000");
    expect(formatTimestamp(3723.456)).toBe("01:02:03.456");
    expect(formatTimestamp(59.9996)).toBe("00:01:00.000");
    expect(formatTimestamp(360_000)).toBe("100:00:00.000");
  });

  it("rejects negative and non-finite times", () => {
    expect(() => formatTimestamp(-1)).toThrow(RangeError);
    expect(() => formatTimestamp(Number.NaN)).toThrow(RangeError);
  });
});

describe("escapeCueText", () => {
  it("escapes markup characters and folds blank lines", () => {
    expect(escapeCueText(" A <b> & B --> C\n\nD ")).toBe("A &lt;b&gt; &amp; B --&gt; C D");
  });
});

describe("toWebVtt", () => {
  it("writes sorted cues with optional ids", () => {
    const vtt = toWebVtt([
      { start: 5.2, end: 6.8, text: "She opens the door.", id: "g5200" },
      { start: 0.2, end: 2.8, text: "A rainy rooftop." },
    ]);
    expect(vtt).toBe(
      [
        "WEBVTT",
        "",
        "00:00:00.200 --> 00:00:02.800",
        "A rainy rooftop.",
        "",
        "g5200",
        "00:00:05.200 --> 00:00:06.800",
        "She opens the door.",
        "",
      ].join("\n"),
    );
  });

  it("skips empty cues, sanitises ids and rejects inverted timings", () => {
    expect(toWebVtt([{ start: 1, end: 2, text: "  " }])).toBe("WEBVTT\n");
    expect(toWebVtt([{ start: 1, end: 2, text: "x", id: "a-->b\nc" }])).toContain("a->b c\n");
    expect(() => toWebVtt([{ start: 2, end: 2, text: "x" }])).toThrow(RangeError);
  });

  it("round-trips through the subtitle parser", () => {
    const cues = [
      { start: 0.2, end: 2.8, text: "Dr. Lin & the <robot> wait." },
      { start: 61.5, end: 64.25, text: "Text on screen: A --> B" },
      { start: 3725.001, end: 3727, text: "Credits roll." },
    ];
    expect(parseSubtitles(toWebVtt(cues))).toEqual(cues);
  });
});
