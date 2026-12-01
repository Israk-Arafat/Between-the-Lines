import type { Gap } from "./gaps.ts";
import type { DescribeCue, DescribeOutput } from "./schemas.ts";

const WORD = /[\p{L}\p{N}]/u;

/**
 * Counts spoken words the way the prompt tells Ember to: whitespace-separated tokens that contain a
 * letter or digit. Contractions, hyphenated words and numbers count as one; lone punctuation as none.
 */
export function countWords(text: string): number {
  let count = 0;
  for (const token of text.split(/\s+/)) if (WORD.test(token)) count++;
  return count;
}

export interface BudgetResult {
  /** Cues that fit their gap's `maxWords`, placed in their gap and sorted by start time. */
  cues: DescribeCue[];
  /** Gaps whose only cue was too long; worth one retry with a tighter instruction. */
  overBudget: string[];
}

/**
 * Keeps the cues that fit their gap's word budget. At most one cue per gap (the first that fits);
 * cues for unknown gaps and empty cues are dropped. A cue for a gap with no budget at all is
 * dropped without a retry, since no rewrite can fit.
 */
export function enforceWordBudgets(
  output: Pick<DescribeOutput, "cues">,
  gaps: readonly Gap[],
): BudgetResult {
  const gapsById = new Map(gaps.map((gap) => [gap.id, gap]));
  const accepted = new Map<string, DescribeCue>();
  const over = new Set<string>();

  for (const cue of output.cues) {
    const gap = gapsById.get(cue.gapId);
    const text = cue.text.replace(/\s+/g, " ").trim();
    if (!gap || accepted.has(gap.id) || countWords(text) === 0) continue;
    if (countWords(text) <= gap.maxWords) {
      accepted.set(gap.id, {
        gapId: gap.id,
        start: gap.start,
        end: gap.end,
        text,
        priority: cue.priority,
      });
    } else if (gap.maxWords > 0) {
      over.add(gap.id);
    }
  }

  return {
    cues: [...accepted.values()].sort((a, b) => a.start - b.start),
    overBudget: [...over].filter((id) => !accepted.has(id)),
  };
}
