import { EMBER_MODEL, PROMPT_VERSION } from "@btl/core";
import { Hono } from "hono";
import { corsMiddleware } from "./cors.ts";
import { createEmberClient } from "./ember.ts";
import type { Env } from "./env.ts";
import { type DescribeDeps, describeRoute } from "./routes/describe.ts";
import { noopUsageRecorder } from "./usage.ts";

export type AppDeps = DescribeDeps;

export const defaultDeps: AppDeps = {
  ember: (env) => createEmberClient({ apiKey: env.MODEL_API_KEY }),
  usageRecorder: () => noopUsageRecorder,
};

export function createApp(deps: AppDeps = defaultDeps) {
  const app = new Hono<{ Bindings: Env }>();

  app.use("*", corsMiddleware);
  app.get("/health", (c) =>
    c.json({ ok: true, model: EMBER_MODEL, promptVersion: PROMPT_VERSION }),
  );
  app.route("/v1/describe", describeRoute(deps));

  app.notFound((c) => c.json({ error: { code: "not_found", message: "Not found" } }, 404));
  app.onError((err, c) => {
    console.error("unhandled error", err.message);
    return c.json({ error: { code: "internal", message: "Internal error" } }, 500);
  });

  return app;
}
