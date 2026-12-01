export const API_BASE: string =
  import.meta.env.VITE_API_URL ?? "https://between-the-lines-api.nhnihal100200.workers.dev";

export const FILM = {
  videoId: "tears-of-steel",
  title: "Tears of Steel",
  mode: "essential",
  /** Too large for Pages (76 MB), so it streams from the original open source host. */
  videoUrl: "https://archive.org/download/Tears-of-Steel/tears_of_steel_720p.mp4",
  captionsUrl: "/captions/tears-of-steel.en.vtt",
  fallbackTrackUrl: "/tracks/tears-of-steel.essential.json",
  credit: "Tears of Steel © Blender Foundation | mango.blender.org (CC BY 3.0)",
  creditUrl: "https://mango.blender.org",
  licenseUrl: "https://creativecommons.org/licenses/by/3.0/",
} as const;

/** From docs/batch-results.md: the v3 full-film run against the deployed API. */
export const BATCH_RESULTS = {
  runtime: "12:14",
  gapPieces: 78,
  cues: 57,
  overBudget: 0,
  calls: 42,
  keyframes: 520,
  framesSent: 266,
  costUsd: 0.013,
  costPerMinUsd: 0.00106,
  cachedShare: 0.6,
} as const;

/** Typical price of professional audio description, per finished minute. */
export const PROFESSIONAL_COST_PER_MIN_USD = 15;
/** The project's total Ember budget for the hackathon. */
export const PROJECT_BUDGET_USD = 10;
