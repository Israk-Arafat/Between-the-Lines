export const API_BASE: string =
  import.meta.env.VITE_API_URL ?? "https://between-the-lines-api.nhnihal100200.workers.dev";

/** From docs/batch-results.md: the v4 full-film run against the deployed API. */
export const BATCH_RESULTS = {
  runtime: "12:14",
  gapPieces: 78,
  cues: 56,
  overBudget: 0,
  calls: 42,
  keyframes: 520,
  framesSent: 265,
  costUsd: 0.0137,
  costPerMinUsd: 0.00112,
  cachedShare: 0.68,
} as const;

/** Typical price of professional audio description, per finished minute. */
export const PROFESSIONAL_COST_PER_MIN_USD = 15;
/** The project's total Ember budget for the hackathon. */
export const PROJECT_BUDGET_USD = 10;
