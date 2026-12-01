import type { BudgetStatus } from "@btl/core";
import { count, eq, sql, sum } from "drizzle-orm";
import { Hono } from "hono";
import { createDb, type Db } from "../db/client.ts";
import { budget, ledger } from "../db/schema.ts";
import type { Env } from "../env.ts";

/**
 * Public numbers for the cost meter and the website counter.
 * - `spentUsd` includes estimates reserved by calls in flight.
 * - `minutesDescribed` is the video time covered by tracks: each track's last cue end, summed.
 * - `avgCostPerMin` is everything the ledger recorded divided by those minutes.
 */
export async function budgetStatus(db: Db): Promise<BudgetStatus> {
  const [row, totals, covered] = await db.batch([
    db.select().from(budget).where(eq(budget.id, 1)),
    db.select({ calls: count(), costUsd: sum(ledger.costUsd) }).from(ledger),
    db.all<{ seconds: number | null }>(sql`
      SELECT SUM((SELECT MAX(json_extract(value, '$.end')) FROM json_each(t.cues_json))) AS seconds
      FROM tracks t
    `),
  ]);
  const minutesDescribed = (covered[0]?.seconds ?? 0) / 60;
  const ledgerCost = Number(totals[0]?.costUsd ?? 0);
  return {
    spentUsd: Math.max(0, row[0]?.spentUsd ?? 0),
    capUsd: row[0]?.capUsd ?? 0,
    calls: totals[0]?.calls ?? 0,
    avgCostPerMin: minutesDescribed > 0 ? ledgerCost / minutesDescribed : 0,
    minutesDescribed,
  };
}

export function budgetRoute() {
  const route = new Hono<{ Bindings: Env }>();
  route.get("/", async (c) => {
    c.header("Cache-Control", "no-cache");
    return c.json(await budgetStatus(createDb(c.env.DB)));
  });
  return route;
}
