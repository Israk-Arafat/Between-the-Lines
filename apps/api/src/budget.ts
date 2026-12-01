/**
 * The $9 hard cap and the per-install daily quota. Each Ember call first reserves a worst-case
 * estimate with a single conditional UPDATE, then settles to what Meta actually billed, so
 * concurrent calls can never push spend past the cap by more than their in-flight overshoot.
 */
import { costUsd, DESCRIBE_SETTINGS, type DescribeRequest, MAX_FRAMES } from "@btl/core";
import { and, eq, sql } from "drizzle-orm";
import type { Db } from "./db/client.ts";
import { budget, installs } from "./db/schema.ts";

/** Each install may spend this much per UTC day. */
export const INSTALL_DAILY_QUOTA_USD = 0.05;
/** System prompt, mode rules and few-shots; measured ~1,700 with the v1 prompt. */
export const PREFIX_TOKENS_ESTIMATE = 3_000;
/** A 512 px frame measured 211 tokens; 1,600 covers a ~1280 px frame that fits in 120 KB. */
export const FRAME_TOKENS_ESTIMATE = 1_600;

/**
 * Upper bound on what one describe call can cost: every input token uncached and the full
 * `max_output_tokens` used. Typically 3–4× the real cost; the difference is refunded on settle.
 */
export function estimateCallUsd(req: DescribeRequest): number {
  const { frames, ...text } = req;
  const inputTokens =
    PREFIX_TOKENS_ESTIMATE +
    Math.min(frames.length, MAX_FRAMES) * FRAME_TOKENS_ESTIMATE +
    Math.ceil(JSON.stringify(text).length / 3);
  return costUsd({
    inputTokens,
    cachedTokens: 0,
    outputTokens: DESCRIBE_SETTINGS.max_output_tokens,
  });
}

export type SpendDenial = "budget_exhausted" | "install_quota";

export interface Reservation {
  installId: string;
  /** UTC day the install quota was charged to; settling uses the same day. */
  day: string;
  estimateUsd: number;
}

export type ReserveResult =
  | { ok: true; reservation: Reservation }
  | { ok: false; reason: SpendDenial };

export interface SpendGuard {
  /** Atomically reserves `estimateUsd` against the global cap and the install's daily quota. */
  reserve(installId: string, estimateUsd: number): Promise<ReserveResult>;
  /** Replaces the reservation with what was billed; `0` refunds it in full. */
  settle(reservation: Reservation, actualUsd: number): Promise<void>;
}

export const utcDay = (date: Date): string => date.toISOString().slice(0, 10);

/** Seconds until the install quota resets at the next UTC midnight. */
export function secondsUntilUtcMidnight(now: Date): number {
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.max(1, Math.ceil((next - now.getTime()) / 1000));
}

export function d1SpendGuard(db: Db, now: () => Date = () => new Date()): SpendGuard {
  const changes = (result: D1Result) => result.meta.changes ?? 0;

  const adjustBudget = (deltaUsd: number) =>
    db
      .update(budget)
      .set({ spentUsd: sql`max(0, ${budget.spentUsd} + ${deltaUsd})` })
      .where(eq(budget.id, 1));

  const adjustInstall = (installId: string, day: string, deltaUsd: number) =>
    db
      .update(installs)
      .set({ spentUsd: sql`max(0, ${installs.spentUsd} + ${deltaUsd})` })
      .where(and(eq(installs.installId, installId), eq(installs.day, day)));

  return {
    async reserve(installId, estimateUsd) {
      const day = utcDay(now());

      const global = await db
        .update(budget)
        .set({ spentUsd: sql`${budget.spentUsd} + ${estimateUsd}` })
        .where(and(eq(budget.id, 1), sql`${budget.spentUsd} + ${estimateUsd} <= ${budget.capUsd}`))
        .run();
      if (changes(global) !== 1) return { ok: false, reason: "budget_exhausted" };

      const install =
        estimateUsd <= INSTALL_DAILY_QUOTA_USD
          ? await db
              .insert(installs)
              .values({ installId, day, spentUsd: estimateUsd })
              .onConflictDoUpdate({
                target: [installs.installId, installs.day],
                set: { spentUsd: sql`${installs.spentUsd} + excluded.spent_usd` },
                setWhere: sql`${installs.spentUsd} + excluded.spent_usd <= ${INSTALL_DAILY_QUOTA_USD}`,
              })
              .run()
          : null;
      if (!install || changes(install) !== 1) {
        await adjustBudget(-estimateUsd).run();
        return { ok: false, reason: "install_quota" };
      }

      return { ok: true, reservation: { installId, day, estimateUsd } };
    },

    async settle({ installId, day, estimateUsd }, actualUsd) {
      const delta = actualUsd - estimateUsd;
      if (delta === 0) return;
      await db.batch([adjustBudget(delta), adjustInstall(installId, day, delta)]);
    },
  };
}
