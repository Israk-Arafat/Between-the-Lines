/** USD per 1M tokens. */
export interface EmberRates {
  input: number;
  cachedInput: number;
  output: number;
}

/** Muse Ember prices in USD per 1M tokens while a request stays at or under 200K input tokens. */
export const EMBER_PRICES = {
  input: 0.1,
  cachedInput: 0.004,
  output: 0.5,
} as const satisfies EmberRates;

/** Muse Ember prices in USD per 1M tokens once a request exceeds 200K input tokens. */
export const EMBER_LONG_CONTEXT_PRICES = {
  input: 0.3,
  cachedInput: 0.012,
  output: 1.5,
} as const satisfies EmberRates;

/** Requests with more input tokens than this are billed at the long-context rates. */
export const LONG_CONTEXT_THRESHOLD = 200_000;

export interface Usage {
  /** All input tokens, cached ones included. */
  inputTokens: number;
  /** The subset of `inputTokens` served from the prompt cache. */
  cachedTokens: number;
  /** All output tokens, reasoning tokens included. */
  outputTokens: number;
}

/** The `usage` object returned by the Responses API. */
export interface ResponsesUsage {
  input_tokens: number;
  output_tokens: number;
  input_tokens_details?: { cached_tokens?: number | null } | null;
  output_tokens_details?: { reasoning_tokens?: number | null } | null;
}

/** Converts Responses API usage. `output_tokens` already includes reasoning tokens. */
export function toUsage(usage: ResponsesUsage): Usage {
  return {
    inputTokens: usage.input_tokens,
    cachedTokens: usage.input_tokens_details?.cached_tokens ?? 0,
    outputTokens: usage.output_tokens,
  };
}

/** The rate table that applies to a request with this many input tokens. */
export function ratesFor(inputTokens: number): EmberRates {
  return inputTokens > LONG_CONTEXT_THRESHOLD ? EMBER_LONG_CONTEXT_PRICES : EMBER_PRICES;
}

/** Cost of one call in USD. Reasoning tokens are billed as output. */
export function costUsd({ inputTokens, cachedTokens, outputTokens }: Usage): number {
  const rates = ratesFor(inputTokens);
  const cached = Math.min(Math.max(0, cachedTokens), inputTokens);
  const fresh = inputTokens - cached;
  return (
    (fresh * rates.input + cached * rates.cachedInput + outputTokens * rates.output) / 1_000_000
  );
}
