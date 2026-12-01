import type { DescribeMode, Usage } from "@btl/core";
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
 * Called after every Ember call. T5 backs this with the D1 ledger and budget reconciliation.
 * A failing recorder is logged and never fails the request.
 */
export interface UsageRecorder {
  record(entry: UsageRecord): Promise<void>;
}

export const noopUsageRecorder: UsageRecorder = {
  async record() {},
};
