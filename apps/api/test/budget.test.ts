import { BudgetStatus, costUsd, type Usage } from "@btl/core";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import {
  d1SpendGuard,
  estimateCallUsd,
  INSTALL_DAILY_QUOTA_USD,
  secondsUntilUtcMidnight,
  utcDay,
} from "../src/budget.ts";
import { createDb } from "../src/db/client.ts";
import { type EmberCall, type EmberClient, EmberError, type EmberResult } from "../src/ember.ts";
import type { Env } from "../src/env.ts";
import { useD1 } from "./d1.ts";
import { describeOutput, describeRequest } from "./fixtures.ts";

const USAGE: Usage = { inputTokens: 2000, cachedTokens: 1400, outputTokens: 400 };
const call = (usage: Usage = USAGE): EmberCall => ({
  usage,
  reasoningTokens: 200,
  costUsd: costUsd(usage),
  latencyMs: 1500,
});
const ok = (output = describeOutput()): EmberResult => ({ ...call(), output });

const d1 = useD1();
let db: D1Database;
let env: Env;
beforeEach(async () => {
  db = await d1.reset();
  env = { MODEL_API_KEY: "test-key", DB: db };
});

const spent = async () =>
  (await db.prepare("SELECT spent_usd FROM budget WHERE id = 1").first<number>("spent_usd")) ?? 0;
const installSpent = async (installId = "install-1234") =>
  (await db
    .prepare("SELECT spent_usd FROM installs WHERE install_id = ? AND day = ?")
    .bind(installId, utcDay(new Date()))
    .first<number>("spent_usd")) ?? 0;
const ledgerRows = async () =>
  (await db.prepare("SELECT * FROM ledger ORDER BY id").all<Record<string, unknown>>()).results;

/** The app with D1-backed guard and ledger; only Ember is scripted. */
function appWith(
  ...script: Array<EmberResult | EmberError | ((n: number) => Promise<EmberResult>)>
) {
  let calls = 0;
  const ember: EmberClient = {
    async describe() {
      calls += 1;
      const next = script.shift();
      if (!next) throw new Error("unexpected Ember call");
      if (next instanceof EmberError) throw next;
      return typeof next === "function" ? next(calls) : next;
    },
  };
  const app = createApp({ ember: () => ember });
  return {
    post: (body = describeRequest()) =>
      app.request(
        "/v1/describe",
        {
          method: "POST",
          body: JSON.stringify(body),
          headers: { "content-type": "application/json" },
        },
        env,
      ),
    calls: () => calls,
  };
}

describe("estimateCallUsd", () => {
  it("over-estimates a typical call and scales with frames", () => {
    const two = estimateCallUsd(describeRequest());
    expect(two).toBeGreaterThan(costUsd({ inputTokens: 2162, cachedTokens: 0, outputTokens: 700 }));
    expect(two).toBeLessThan(0.005);
    const eight = estimateCallUsd(
      describeRequest({ frames: Array(8).fill(describeRequest().frames[0]) }),
    );
    expect(eight).toBeGreaterThan(two);
  });
});

describe("spend guard on POST /v1/describe", () => {
  it("holds the estimate during the call and settles to the billed cost", async () => {
    const estimate = estimateCallUsd(describeRequest());
    let duringCall = 0;
    const { post } = appWith(async () => {
      duringCall = await spent();
      return ok();
    });

    const res = await post();

    expect(res.status).toBe(200);
    expect(duringCall).toBeCloseTo(estimate, 12);
    expect(await spent()).toBeCloseTo(costUsd(USAGE), 12);
    expect(await installSpent()).toBeCloseTo(costUsd(USAGE), 12);
  });

  it("writes one ledger row per Ember call", async () => {
    const { post } = appWith(ok());
    await post();

    expect(await ledgerRows()).toEqual([
      expect.objectContaining({
        install_id: "install-1234",
        video_id: "tears-of-steel",
        route: "describe",
        mode: "essential",
        attempt: "initial",
        ok: 1,
        error: null,
        input_tokens: 2000,
        cached_tokens: 1400,
        output_tokens: 400,
        reasoning_tokens: 200,
        latency_ms: 1500,
      }),
    ]);
    const [row] = await ledgerRows();
    expect(row?.cost_usd).toBeCloseTo(costUsd(USAGE), 12);
    expect(Date.parse(String(row?.ts))).not.toBeNaN();
  });

  it("refunds the whole reservation when Meta fails before billing", async () => {
    const { post } = appWith(new EmberError("upstream", "down", { status: 503, latencyMs: 40 }));

    expect((await post()).status).toBe(502);
    expect(await spent()).toBe(0);
    expect(await installSpent()).toBe(0);
    expect(await ledgerRows()).toEqual([
      expect.objectContaining({ ok: 0, error: "upstream", cost_usd: 0, input_tokens: 0 }),
    ]);
  });

  it("keeps what a failed but billed call cost", async () => {
    const billed = call({ inputTokens: 2000, cachedTokens: 0, outputTokens: 700 });
    const { post } = appWith(
      new EmberError("truncated", "max tokens", { call: billed, latencyMs: 1 }),
    );

    expect((await post()).status).toBe(502);
    expect(await spent()).toBeCloseTo(billed.costUsd, 12);
  });

  it("reconciles the initial call and the retry separately", async () => {
    const long = "A towering robot slowly lifts its enormous arm over the bridge.";
    const retryUsage = { inputTokens: 1900, cachedTokens: 1400, outputTokens: 300 };
    const { post, calls } = appWith(
      ok(describeOutput({ cues: [{ gapId: "g1000", text: long, priority: "essential" }] })),
      { ...call(retryUsage), output: describeOutput({ cues: [] }) },
    );

    await post();

    expect(calls()).toBe(2);
    expect(await spent()).toBeCloseTo(costUsd(USAGE) + costUsd(retryUsage), 12);
    expect((await ledgerRows()).map((r) => r.attempt)).toEqual(["initial", "retry"]);
  });

  it("returns 402 budget_exhausted without calling Ember once the cap is reached", async () => {
    await db.prepare("UPDATE budget SET spent_usd = cap_usd - 0.0001").run();
    const { post, calls } = appWith();

    const res = await post();

    expect(res.status).toBe(402);
    expect(await res.json()).toMatchObject({ error: { code: "budget_exhausted" } });
    expect(calls()).toBe(0);
    expect(await spent()).toBeCloseTo(8.9999, 12);
    expect(await installSpent()).toBe(0);
    expect(await ledgerRows()).toEqual([]);
  });

  it("skips the retry when the cap is reached mid-request but still returns cues", async () => {
    const long = "A towering robot slowly lifts its enormous arm over the bridge.";
    const { post, calls } = appWith(async () => {
      await db.prepare("UPDATE budget SET spent_usd = cap_usd").run();
      return ok(
        describeOutput({
          cues: [
            { gapId: "g1000", text: long, priority: "essential" },
            { gapId: "g8000", text: "Soldiers raise their rifles.", priority: "helpful" },
          ],
        }),
      );
    });

    const res = await post();

    expect(res.status).toBe(200);
    expect(calls()).toBe(1);
    expect(((await res.json()) as { cues: { gapId: string }[] }).cues.map((c) => c.gapId)).toEqual([
      "g8000",
    ]);
  });

  it("returns 429 install_quota once an install has spent its daily quota", async () => {
    await db
      .prepare("INSERT INTO installs (install_id, day, spent_usd) VALUES (?, ?, ?)")
      .bind("install-1234", utcDay(new Date()), INSTALL_DAILY_QUOTA_USD - 0.0001)
      .run();
    const { post, calls } = appWith();

    const res = await post();

    expect(res.status).toBe(429);
    expect(await res.json()).toMatchObject({ error: { code: "install_quota" } });
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(calls()).toBe(0);
    expect(await spent()).toBe(0);

    // Another install is unaffected.
    const other = appWith(ok());
    expect((await other.post(describeRequest({ installId: "install-5678" }))).status).toBe(200);
  });
});

describe("d1SpendGuard", () => {
  it("lets only one of two concurrent reservations take the last of the budget", async () => {
    await db.prepare("UPDATE budget SET spent_usd = cap_usd - 0.015").run();
    const guard = d1SpendGuard(createDb(db));

    const results = await Promise.all([
      guard.reserve("install-aaaa", 0.01),
      guard.reserve("install-bbbb", 0.01),
    ]);

    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toEqual({ ok: false, reason: "budget_exhausted" });
    expect(await spent()).toBeCloseTo(8.995, 12);
  });

  it("charges the install quota to the day of the reservation", async () => {
    const guard = d1SpendGuard(createDb(db), () => new Date("2026-12-01T23:59:59Z"));
    const reserved = await guard.reserve("install-aaaa", 0.01);
    if (!reserved.ok) throw new Error("expected a reservation");
    await guard.settle(reserved.reservation, 0.002);

    const row = await db.prepare("SELECT day, spent_usd FROM installs").first();
    expect(row).toEqual({ day: "2026-12-01", spent_usd: expect.closeTo(0.002, 12) });
    expect(await spent()).toBeCloseTo(0.002, 12);
  });

  it("resets the quota at UTC midnight", () => {
    expect(secondsUntilUtcMidnight(new Date("2026-12-01T23:59:00Z"))).toBe(60);
  });
});

describe("GET /v1/budget", () => {
  const getBudget = async () => {
    const res = await createApp().request("/v1/budget", {}, env);
    expect(res.status).toBe(200);
    return BudgetStatus.parse(await res.json());
  };

  it("starts empty with the $9 cap", async () => {
    expect(await getBudget()).toEqual({
      spentUsd: 0,
      capUsd: 9,
      calls: 0,
      avgCostPerMin: 0,
      minutesDescribed: 0,
    });
  });

  it("reports spend, calls and cost per described minute from the ledger and tracks", async () => {
    await appWith(ok()).post();

    const status = await getBudget();
    const minutes = 11 / 60; // the last cue ends at 0:11
    expect(status.calls).toBe(1);
    expect(status.spentUsd).toBeCloseTo(costUsd(USAGE), 12);
    expect(status.minutesDescribed).toBeCloseTo(minutes, 12);
    expect(status.avgCostPerMin).toBeCloseTo(costUsd(USAGE) / minutes, 12);
  });
});

describe("describe rate limit", () => {
  const limiter = (limit: number) => {
    const counts = new Map<string, number>();
    return {
      async limit({ key }: { key: string }) {
        const n = (counts.get(key) ?? 0) + 1;
        counts.set(key, n);
        return { success: n <= limit };
      },
    } as RateLimit;
  };

  it("returns 429 rate_limited per install before reserving budget", async () => {
    env.DESCRIBE_LIMITER = limiter(1);
    const { post, calls } = appWith(ok(), ok());

    expect((await post()).status).toBe(200);
    const limited = await post();
    expect(limited.status).toBe(429);
    expect(await limited.json()).toMatchObject({ error: { code: "rate_limited" } });
    expect(limited.headers.get("retry-after")).toBe("60");
    expect(calls()).toBe(1);
    expect(await spent()).toBeCloseTo(costUsd(USAGE), 12);

    expect((await post(describeRequest({ installId: "install-5678" }))).status).toBe(200);
  });

  it("fails open when the limiter errors", async () => {
    env.DESCRIBE_LIMITER = {
      limit: async () => {
        throw new Error("limiter down");
      },
    } as unknown as RateLimit;
    expect((await appWith(ok()).post()).status).toBe(200);
  });
});
