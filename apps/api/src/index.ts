import { EMBER_PRICES } from "@btl/core";
import { Hono } from "hono";

export interface Env {
  MODEL_API_KEY: string;
}

const app = new Hono<{ Bindings: Env }>();

app.get("/health", (c) => c.json({ ok: true, prices: EMBER_PRICES }));

export default app;
