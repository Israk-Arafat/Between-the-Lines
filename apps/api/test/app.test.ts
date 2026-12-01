import { PROMPT_VERSION } from "@btl/core";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { originMatcher } from "../src/cors.ts";
import type { Env } from "../src/env.ts";
import { NO_DB } from "./fixtures.ts";

const app = createApp({
  ember: () => {
    throw new Error("not used");
  },
  usageRecorder: () => ({ record: async () => {} }),
});

const preflight = (origin: string, env: Env = { MODEL_API_KEY: "k", DB: NO_DB }) =>
  app.request(
    "/v1/describe",
    {
      method: "OPTIONS",
      headers: {
        Origin: origin,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type",
      },
    },
    env,
  );

describe("GET /health", () => {
  it("reports the model and prompt version", async () => {
    const res = await app.request("/health", {}, { MODEL_API_KEY: "k", DB: NO_DB });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      model: "muse-ember-1.0",
      promptVersion: PROMPT_VERSION,
    });
  });
});

describe("CORS", () => {
  it("allows the extension and local dev origins by default", async () => {
    for (const origin of [
      "chrome-extension://abcdefghijklmnopabcdefghijklmnop",
      "http://localhost:5173",
      "http://127.0.0.1:8787",
    ]) {
      const res = await preflight(origin);
      expect(res.headers.get("access-control-allow-origin")).toBe(origin);
    }
  });

  it("does not allow other origins", async () => {
    const res = await preflight("https://evil.example");
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("uses ALLOWED_ORIGINS when set", async () => {
    const env = {
      MODEL_API_KEY: "k",
      DB: NO_DB,
      ALLOWED_ORIGINS: "https://*.btl.pages.dev, https://btl.app",
    };
    expect(
      (await preflight("https://preview.btl.pages.dev", env)).headers.get(
        "access-control-allow-origin",
      ),
    ).toBe("https://preview.btl.pages.dev");
    expect(
      (await preflight("http://localhost:5173", env)).headers.get("access-control-allow-origin"),
    ).toBeNull();
  });

  it("matches a wildcard against a single label only", () => {
    const match = originMatcher("https://*.pages.dev,http://localhost:*");
    expect(match("https://a.pages.dev")).toBe(true);
    expect(match("https://a.b.pages.dev")).toBe(false);
    expect(match("https://evil.com.pages.dev.evil.com")).toBe(false);
    expect(match("http://localhost:3000")).toBe(true);
    expect(match("http://localhost:3000.evil.com")).toBe(false);
  });
});
