import { EMBER_MODEL, PROMPT_VERSION } from "@btl/core";
import { Hono } from "hono";
import { d1SpendGuard } from "./budget.ts";
import { corsMiddleware } from "./cors.ts";
import { createDb } from "./db/client.ts";
import { createEmberClient } from "./ember.ts";
import type { Env } from "./env.ts";
import { budgetRoute } from "./routes/budget.ts";
import { type DescribeDeps, describeRoute } from "./routes/describe.ts";
import { type TracksDeps, tracksRoute } from "./routes/tracks.ts";
import { d1TrackStore } from "./tracks.ts";
import { d1UsageRecorder } from "./usage.ts";

export type AppDeps = DescribeDeps & TracksDeps;

export const defaultDeps: AppDeps = {
  ember: (env) => createEmberClient({ apiKey: env.MODEL_API_KEY }),
  usageRecorder: (env) => d1UsageRecorder(createDb(env.DB)),
  spendGuard: (env) => d1SpendGuard(createDb(env.DB)),
  trackStore: (env) => d1TrackStore(createDb(env.DB)),
};

/** Tests override individual dependencies; the rest use D1 from the env. */
export function createApp(overrides: Partial<AppDeps> = {}) {
  const deps: AppDeps = { ...defaultDeps, ...overrides };
  const app = new Hono<{ Bindings: Env }>();

  app.use("*", corsMiddleware);
  app.get("/health", (c) =>
    c.json({ ok: true, model: EMBER_MODEL, promptVersion: PROMPT_VERSION }),
  );
  app.route("/v1/describe", describeRoute(deps));
  app.route("/v1/tracks", tracksRoute(deps));
  app.route("/v1/budget", budgetRoute());

  app.notFound((c) => c.json({ error: { code: "not_found", message: "Not found" } }, 404));
  app.onError((err, c) => {
    console.error("unhandled error", err.message);
    return c.json({ error: { code: "internal", message: "Internal error" } }, 500);
  });

  return app;
}
