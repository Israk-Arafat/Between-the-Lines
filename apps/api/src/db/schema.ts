import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";

/** The global hard cap. One row (`id = 1`), seeded by a migration. */
export const budget = sqliteTable(
  "budget",
  {
    id: integer("id").primaryKey(),
    capUsd: real("cap_usd").notNull().default(9),
    /** Settled spend plus estimates reserved by calls still in flight. */
    spentUsd: real("spent_usd").notNull().default(0),
  },
  (t) => [check("budget_single_row", sql`${t.id} = 1`)],
);

/** One row per Ember call, billed or not. */
export const ledger = sqliteTable(
  "ledger",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    /** ISO 8601. */
    ts: text("ts").notNull(),
    installId: text("install_id").notNull(),
    videoId: text("video_id").notNull(),
    route: text("route").notNull(),
    mode: text("mode").notNull(),
    attempt: text("attempt").notNull(),
    ok: integer("ok", { mode: "boolean" }).notNull(),
    error: text("error"),
    inputTokens: integer("input_tokens").notNull(),
    cachedTokens: integer("cached_tokens").notNull(),
    outputTokens: integer("output_tokens").notNull(),
    reasoningTokens: integer("reasoning_tokens").notNull(),
    costUsd: real("cost_usd").notNull(),
    latencyMs: integer("latency_ms").notNull(),
  },
  (t) => [index("ledger_ts_idx").on(t.ts), index("ledger_video_idx").on(t.videoId)],
);

/** Description tracks, built up cue by cue as videos are described. */
export const tracks = sqliteTable(
  "tracks",
  {
    videoId: text("video_id").notNull(),
    pipelineVersion: text("pipeline_version").notNull(),
    mode: text("mode").notNull(),
    status: text("status", { enum: ["partial", "complete"] })
      .notNull()
      .default("partial"),
    /** JSON array of `TrackCue`, sorted by start time, one cue per id. */
    cuesJson: text("cues_json").notNull().default("[]"),
    costUsd: real("cost_usd").notNull().default(0),
    /** ISO 8601. */
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.videoId, t.pipelineVersion, t.mode] })],
);

/** Per-install spend per UTC day, for the daily quota. */
export const installs = sqliteTable(
  "installs",
  {
    installId: text("install_id").notNull(),
    /** `YYYY-MM-DD`, UTC. */
    day: text("day").notNull(),
    spentUsd: real("spent_usd").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.installId, t.day] })],
);
