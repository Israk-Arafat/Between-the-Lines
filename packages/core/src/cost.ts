/** Muse Ember prices in USD per 1M tokens (valid while a request stays under 200K input tokens). */
export const EMBER_PRICES = {
  input: 0.1,
  cachedInput: 0.004,
  output: 0.5,
} as const;

/** Above this many input tokens, every rate triples. */
export const LONG_CONTEXT_THRESHOLD = 200_000;

export interface Usage {
  inputTokens: number;
  cachedTokens: number;
  /** Includes reasoning tokens. */
  outputTokens: number;
}

/** Cost of one call in USD. Reasoning tokens are billed as output. */
export function costUsd({ inputTokens, cachedTokens, outputTokens }: Usage): number {
  const multiplier = inputTokens > LONG_CONTEXT_THRESHOLD ? 3 : 1;
  const fresh = Math.max(0, inputTokens - cachedTokens);
  return (
    (multiplier *
      (fresh * EMBER_PRICES.input +
        cachedTokens * EMBER_PRICES.cachedInput +
        outputTokens * EMBER_PRICES.output)) /
    1_000_000
  );
}
