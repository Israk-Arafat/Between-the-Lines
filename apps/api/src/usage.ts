import type { DescribeMode, Usage } from "@btl/core";
import type { Db } from "./db/client.ts";
import { ledger } from "./db/schema.ts";
import type { EmberErrorKind } from "./ember.ts";

/** One Ember call, successful or not, as the ledger will store it. */
export interface UsageRecord {
  route: "describe";
  /** `retry` is the second, tighter-budget call for over-long cues. */
  attempt: "initial" | "retry";
  videoId: string;
  installId: string;
  mode: DescribeMode;
  ok: boolean;
  error?: EmberErrorKind;
  /** Zero for calls Meta did not bill (upstream errors, timeouts). */
  usage: Usage;
  reasoningTokens: number;
  costUsd: number;
  latencyMs: number;
}

/**
 * Called after every Ember call, with the D1 ledger behind it in production.
 * A failing recorder is logged and never fails the request.
 */
export interface UsageRecorder {
  record(entry: UsageRecord): Promise<void>;
}

export const noopUsageRecorder: UsageRecorder = {
  async record() {},
};

/** Writes one `ledger` row per Ember call. */
export function d1UsageRecorder(db: Db, now: () => Date = () => new Date()): UsageRecorder {
  return {
    async record(entry) {
      await db.insert(ledger).values({
        ts: now().toISOString(),
        installId: entry.installId,
        videoId: entry.videoId,
        route: entry.route,
        mode: entry.mode,
        attempt: entry.attempt,
        ok: entry.ok,
        error: entry.error ?? null,
        inputTokens: entry.usage.inputTokens,
        cachedTokens: entry.usage.cachedTokens,
        outputTokens: entry.usage.outputTokens,
        reasoningTokens: entry.reasoningTokens,
        costUsd: entry.costUsd,
        latencyMs: Math.round(entry.latencyMs),
      });
    },
  };
}
