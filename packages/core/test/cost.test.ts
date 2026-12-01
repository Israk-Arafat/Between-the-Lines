import { describe, expect, it } from "vitest";
import { costUsd, ratesFor, toUsage } from "../src/cost.ts";

describe("costUsd", () => {
  it("bills fresh input, cached input and output at their own rates", () => {
    // 2,500 fresh × $0.10/M + 4,000 cached × $0.004/M + 150 output × $0.50/M
    expect(costUsd({ inputTokens: 6_500, cachedTokens: 4_000, outputTokens: 150 })).toBeCloseTo(
      0.000341,
      9,
    );
  });

  it("matches the spike's warm 4-frame describe call", () => {
    // 1,192 fresh + 1,396 cached input, 408 output (reasoning included) ≈ $0.00033
    expect(costUsd({ inputTokens: 2_588, cachedTokens: 1_396, outputTokens: 408 })).toBeCloseTo(
      0.000329,
      6,
    );
  });

  it("uses the long-context rates only above 200K input tokens", () => {
    expect(ratesFor(200_000)).toEqual({ input: 0.1, cachedInput: 0.004, output: 0.5 });
    expect(ratesFor(200_001)).toEqual({ input: 0.3, cachedInput: 0.012, output: 1.5 });
    const long = costUsd({ inputTokens: 300_000, cachedTokens: 100_000, outputTokens: 1_000 });
    expect(long).toBeCloseTo((200_000 * 0.3 + 100_000 * 0.012 + 1_000 * 1.5) / 1_000_000, 12);
  });

  it("never bills more cached tokens than input tokens", () => {
    expect(costUsd({ inputTokens: 100, cachedTokens: 500, outputTokens: 0 })).toBeCloseTo(
      (100 * 0.004) / 1_000_000,
      12,
    );
  });
});

describe("toUsage", () => {
  it("maps Responses API usage, keeping reasoning inside output", () => {
    expect(
      toUsage({
        input_tokens: 2_588,
        input_tokens_details: { cached_tokens: 1_396 },
        output_tokens: 429,
        output_tokens_details: { reasoning_tokens: 216 },
      }),
    ).toEqual({ inputTokens: 2_588, cachedTokens: 1_396, outputTokens: 429 });
    expect(toUsage({ input_tokens: 10, output_tokens: 5, input_tokens_details: null })).toEqual({
      inputTokens: 10,
      cachedTokens: 0,
      outputTokens: 5,
    });
  });
});
