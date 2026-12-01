import { describe, expect, it } from "vitest";
import { costUsd } from "../src/cost.ts";

describe("costUsd", () => {
  it("bills fresh input, cached input and output at their own rates", () => {
    // 2,500 fresh × $0.10/M + 4,000 cached × $0.004/M + 150 output × $0.50/M
    expect(costUsd({ inputTokens: 6_500, cachedTokens: 4_000, outputTokens: 150 })).toBeCloseTo(
      0.000341,
      9,
    );
  });

  it("triples every rate above 200K input tokens", () => {
    const base = costUsd({ inputTokens: 200_000, cachedTokens: 0, outputTokens: 100 });
    const long = costUsd({ inputTokens: 200_001, cachedTokens: 0, outputTokens: 100 });
    expect(long).toBeCloseTo(((200_001 * 0.1 + 100 * 0.5) * 3) / 1_000_000, 12);
    expect(long).toBeGreaterThan(base * 2.9);
  });
});
