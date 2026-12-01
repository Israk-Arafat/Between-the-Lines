import { describe, expect, it } from "vitest";
import {
  type CaptionCue,
  isNonSpeech,
  parseJson3,
  parseSubtitles,
  parseTimestamp,
  planGaps,
  wordBudget,
} from "../src/gaps.ts";

const cue = (start: number, end: number, text = "line"): CaptionCue => ({ start, end, text });

describe("wordBudget", () => {
  it("is floor((silence − 0.4) × 2.5 × ttsRate)", () => {
    expect(wordBudget(2)).toBe(4);
    expect(wordBudget(2, 1.4)).toBe(5);
    expect(wordBudget(1.5)).toBe(2);
    expect(wordBudget(0.3)).toBe(0);
  });
});

describe("isNonSpeech", () => {
  it("recognises sound tags and music symbols", () => {
    for (const text of ["[Music]", "[Applause]", "(laughs)", "♪♪", ">> [MUSIC PLAYING]", " "]) {
      expect(isNonSpeech(text)).toBe(true);
    }
    for (const text of ["[Music] hello", "♪ la la ♪", ">> Hi there"]) {
      expect(isNonSpeech(text)).toBe(false);
    }
  });
});

describe("planGaps", () => {
  it("finds a padded leading gap and the gaps between cues", () => {
    expect(planGaps([cue(3, 5), cue(7, 8)])).toEqual([
      { id: "g200", start: 0.2, end: 2.8, maxWords: 6 },
      { id: "g5200", start: 5.2, end: 6.8, maxWords: 4 },
    ]);
  });

  it("drops silences under 1.5 s and keeps exactly 1.5 s", () => {
    const gaps = planGaps([cue(0, 1), cue(2.4, 3), cue(4.5, 6)]);
    expect(gaps).toEqual([{ id: "g3200", start: 3.2, end: 4.3, maxWords: 2 }]);
  });

  it("adds a trailing gap only when the duration is known", () => {
    expect(planGaps([cue(0, 5)])).toEqual([]);
    expect(planGaps([cue(0, 5)], { duration: 9 })).toEqual([
      { id: "g5200", start: 5.2, end: 8.8, maxWords: 9 },
    ]);
  });

  it("returns the whole video when there are no cues", () => {
    expect(planGaps([], { duration: 4 })).toEqual([
      { id: "g200", start: 0.2, end: 3.8, maxWords: 9 },
    ]);
    expect(planGaps([])).toEqual([]);
  });

  it("treats [Music] and [Applause] cues as silence", () => {
    const gaps = planGaps([cue(0, 1), cue(1, 4, "[Music]"), cue(4, 6, "[Applause]"), cue(6, 7)]);
    expect(gaps).toEqual([{ id: "g1200", start: 1.2, end: 5.8, maxWords: 11 }]);
  });

  it("merges overlapping and unsorted cues", () => {
    const gaps = planGaps([cue(6, 7), cue(0, 3), cue(2, 4)], { duration: 7 });
    expect(gaps).toEqual([{ id: "g4200", start: 4.2, end: 5.8, maxWords: 4 }]);
  });

  it("scales the word budget with ttsRate", () => {
    const [gap] = planGaps([cue(0, 1), cue(5, 6)], { ttsRate: 1.4 });
    expect(gap?.maxWords).toBe(12); // floor(3.6 × 2.5 × 1.4)
  });

  it("uses word timings to find pauses inside a long cue", () => {
    const longCue: CaptionCue = {
      start: 0,
      end: 10,
      text: "so we wait",
      words: [
        { start: 0, text: "so" },
        { start: 0.3, text: "we" },
        { start: 0.6, text: "[Music]" },
        { start: 7, text: "wait" },
      ],
    };
    // "we" ends at most 0.8 s after it starts (1.1); "wait" ends by 7.8.
    expect(planGaps([longCue], { duration: 10 })).toEqual([
      { id: "g1300", start: 1.3, end: 6.8, maxWords: 13 },
      { id: "g8000", start: 8, end: 9.8, maxWords: 4 },
    ]);
  });

  it("produces ids that stay stable when later cues arrive", () => {
    const early = planGaps([cue(0, 1), cue(4, 5)]);
    const later = planGaps([cue(0, 1), cue(4, 5), cue(9, 10)]);
    expect(later[0]).toEqual(early[0]);
  });
});

describe("parseJson3", () => {
  const doc = {
    events: [
      { tStartMs: 0, dDurationMs: 99_000, id: 1 },
      {
        tStartMs: 1_000,
        dDurationMs: 4_000,
        segs: [
          { utf8: "hello" },
          { utf8: " there", tOffsetMs: 400 },
          { utf8: " friend", tOffsetMs: 900 },
        ],
      },
      { tStartMs: 3_000, dDurationMs: 2_000, aAppend: 1, segs: [{ utf8: "\n" }] },
      { tStartMs: 6_000, dDurationMs: 2_500, segs: [{ utf8: "[Music]" }] },
      { tStartMs: 9_000, dDurationMs: 1_000, segs: [{ utf8: "Manual " }, { utf8: "caption" }] },
    ],
  };

  it("parses events into cues with word timings", () => {
    expect(parseJson3(JSON.stringify(doc))).toEqual([
      {
        start: 1,
        end: 5,
        text: "hello there friend",
        words: [
          { start: 1, text: "hello" },
          { start: 1.4, text: "there" },
          { start: 1.9, text: "friend" },
        ],
      },
      { start: 6, end: 8.5, text: "[Music]" },
      { start: 9, end: 10, text: "Manual caption" },
    ]);
  });

  it("accepts an already-parsed document", () => {
    expect(parseJson3(doc)).toHaveLength(3);
    expect(parseJson3({})).toEqual([]);
  });
});

describe("parseTimestamp", () => {
  it("handles WebVTT and SRT forms", () => {
    expect(parseTimestamp("01:02:03.456")).toBe(3723.456);
    expect(parseTimestamp("02:03.5")).toBe(123.5);
    expect(parseTimestamp("00:00:01,250")).toBe(1.25);
    expect(() => parseTimestamp("nope")).toThrow(SyntaxError);
  });
});

describe("parseSubtitles", () => {
  it("parses WebVTT, skipping header, NOTE and STYLE blocks", () => {
    const vtt = [
      "\uFEFFWEBVTT - demo",
      "",
      "NOTE a comment",
      "",
      "STYLE",
      "::cue { color: lime }",
      "",
      "intro",
      "00:01.000 --> 00:03.500 align:start position:10%",
      "<v Dr. Lin>Hold the <b>beam</b> &amp; wait</v>",
      "second line",
      "",
      "00:00:05.000 --> 00:00:06.000",
      "&lt;not a tag&gt;",
      "",
    ].join("\r\n");
    expect(parseSubtitles(vtt)).toEqual([
      { start: 1, end: 3.5, text: "Hold the beam & wait\nsecond line" },
      { start: 5, end: 6, text: "<not a tag>" },
    ]);
  });

  it("parses SRT", () => {
    const srt =
      "1\n00:00:01,000 --> 00:00:02,500\nHi.\n\n2\n00:00:04,000 --> 00:00:05,000\n<i>Bye.</i>\n";
    expect(parseSubtitles(srt)).toEqual([
      { start: 1, end: 2.5, text: "Hi." },
      { start: 4, end: 5, text: "Bye." },
    ]);
  });

  it("turns YouTube inline timestamps into word timings", () => {
    const vtt =
      "WEBVTT\n\n00:00:01.000 --> 00:00:04.000\nwe<00:00:01.500><c> need</c><00:00:02.100><c> power</c>\n";
    const [parsed] = parseSubtitles(vtt);
    expect(parsed).toEqual({
      start: 1,
      end: 4,
      text: "we need power",
      words: [
        { start: 1, text: "we" },
        { start: 1.5, text: "need" },
        { start: 2.1, text: "power" },
      ],
    });
  });

  it("skips blocks with malformed timings", () => {
    expect(parseSubtitles("WEBVTT\n\nxx --> yy\nbad\n\n00:01.000 --> 00:02.000\nok")).toEqual([
      { start: 1, end: 2, text: "ok" },
    ]);
  });
});
