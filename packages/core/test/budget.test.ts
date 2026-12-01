import { describe, expect, it } from "vitest";
import { countWords, enforceWordBudgets } from "../src/budget.ts";
import type { Gap } from "../src/gaps.ts";
import type { DescribeOutput } from "../src/schemas.ts";

type Cue = DescribeOutput["cues"][number];
const cue = (gapId: string, text: string, priority: Cue["priority"] = "essential"): Cue => ({
  gapId,
  text,
  priority,
});

const gaps: Gap[] = [
  { id: "g1000", start: 1, end: 4, maxWords: 5 },
  { id: "g8000", start: 8, end: 9.6, maxWords: 2 },
  { id: "g12000", start: 12, end: 12.5, maxWords: 0 },
];

describe("countWords", () => {
  it("counts contractions, hyphenated words and numbers as one word", () => {
    expect(countWords("She's a robotic-armed pilot, 25 floors up.")).toBe(7);
  });

  it("ignores lone punctuation and extra whitespace", () => {
    expect(countWords("  He runs — fast !  ")).toBe(3);
    expect(countWords("")).toBe(0);
  });

  it("counts non-Latin words", () => {
    expect(countWords("Text: Café Ünïcode 東京")).toBe(4);
  });
});

describe("enforceWordBudgets", () => {
  it("keeps cues within budget, placed in their gap and sorted by start", () => {
    const result = enforceWordBudgets(
      { cues: [cue("g8000", "She nods.", "helpful"), cue("g1000", "A man  climbs a ladder.")] },
      gaps,
    );
    expect(result).toEqual({
      cues: [
        { gapId: "g1000", start: 1, end: 4, text: "A man climbs a ladder.", priority: "essential" },
        { gapId: "g8000", start: 8, end: 9.6, text: "She nods.", priority: "helpful" },
      ],
      overBudget: [],
    });
  });

  it("reports over-budget gaps for retry", () => {
    const result = enforceWordBudgets({ cues: [cue("g8000", "She slowly nods her head.")] }, gaps);
    expect(result).toEqual({ cues: [], overBudget: ["g8000"] });
  });

  it("drops unknown gaps, empty cues and cues for zero-word gaps without retry", () => {
    const result = enforceWordBudgets(
      { cues: [cue("g999", "Rain."), cue("g1000", "  — "), cue("g12000", "Rain.")] },
      gaps,
    );
    expect(result).toEqual({ cues: [], overBudget: [] });
  });

  it("keeps one cue per gap, preferring the first that fits", () => {
    const result = enforceWordBudgets(
      {
        cues: [
          cue("g8000", "Far too many words here."),
          cue("g8000", "She nods."),
          cue("g8000", "He nods."),
        ],
      },
      gaps,
    );
    expect(result.cues.map((c) => c.text)).toEqual(["She nods."]);
    expect(result.overBudget).toEqual([]);
  });
});
