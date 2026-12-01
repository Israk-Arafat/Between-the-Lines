import { describe, expect, it } from "vitest";
import {
  createApiClient,
  type LiveDescribeRequest,
  parseRetryAfter,
  toApiError,
} from "../lib/describe/api.ts";

const NOW = Date.UTC(2026, 11, 1, 12);
const request: LiveDescribeRequest = {
  videoId: "dQw4w9WgXcQ",
  title: "A video",
  mode: "essential",
  registry: [],
  recentCues: [],
  captions: "",
  gaps: [{ id: "g1000", start: 1, end: 4, maxWords: 6 }],
  frames: [{ time: 0.5, image: "data:image/jpeg;base64,AAAA" }],
};
const okBody = {
  cues: [{ gapId: "g1000", start: 1, end: 4, text: "A door opens.", priority: "essential" }],
  registry: [],
  pause: { needed: false, afterFrame: -1, text: "" },
  usage: { inputTokens: 2000, cachedTokens: 1500, outputTokens: 200 },
  costUsd: 0.0003,
};
const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });

function client(responses: Response[]) {
  const calls: Array<{ url: string; body?: unknown }> = [];
  let clock = NOW;
  const api = createApiClient({
    baseUrl: () => "https://api.example/",
    installId: () => "install-abc123",
    now: () => clock,
    fetch: async (input, init) => {
      calls.push({
        url: String(input),
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      });
      const res = responses.shift();
      if (!res) throw new TypeError("Failed to fetch");
      return res;
    },
  });
  return { api, calls, advance: (ms: number) => (clock += ms) };
}

describe("toApiError", () => {
  it("maps 402, 429 and 5xx to typed codes", () => {
    const e402 = toApiError(
      402,
      { error: { code: "budget_exhausted", message: "cap" } },
      null,
      NOW,
    );
    expect(e402).toMatchObject({ code: "budget_exhausted", httpStatus: 402, message: "cap" });
    expect(e402.retryAt).toBeGreaterThan(NOW);
    expect(toApiError(429, { error: { code: "rate_limited" } }, "60", NOW)).toMatchObject({
      code: "rate_limited",
      retryAt: NOW + 60_000,
    });
    expect(toApiError(429, { error: { code: "install_quota" } }, null, NOW).code).toBe(
      "install_quota",
    );
    expect(toApiError(504, { error: { code: "upstream_timeout" } }, null, NOW)).toMatchObject({
      code: "upstream",
      serverCode: "upstream_timeout",
    });
    expect(toApiError(413, null, null, NOW).code).toBe("invalid_request");
  });

  it("parses Retry-After as seconds or a date", () => {
    expect(parseRetryAfter("5", NOW)).toBe(NOW + 5000);
    expect(parseRetryAfter("Wed, 02 Dec 2026 00:00:00 GMT", NOW)).toBe(Date.UTC(2026, 11, 2));
    expect(parseRetryAfter(null, NOW)).toBeUndefined();
  });
});

describe("createApiClient", () => {
  it("adds the install id and returns the parsed response", async () => {
    const { api, calls } = client([json(200, okBody)]);
    const outcome = await api.describe(request);
    expect(outcome.ok && outcome.response.cues[0]?.text).toBe("A door opens.");
    expect(calls[0]?.url).toBe("https://api.example/v1/describe");
    expect(calls[0]?.body).toMatchObject({ installId: "install-abc123", videoId: request.videoId });
  });

  it("refuses calls locally until a 429's Retry-After has passed", async () => {
    const { api, calls, advance } = client([
      json(429, { error: { code: "rate_limited", message: "slow" } }, { "retry-after": "30" }),
      json(200, okBody),
    ]);
    expect(await api.describe(request)).toMatchObject({
      ok: false,
      error: { code: "rate_limited" },
    });
    expect(await api.describe(request)).toMatchObject({
      ok: false,
      error: { code: "rate_limited" },
    });
    expect(calls).toHaveLength(1);
    advance(30_000);
    expect((await api.describe(request)).ok).toBe(true);
    expect(calls).toHaveLength(2);
  });

  it("validates requests locally", async () => {
    const { api, calls } = client([]);
    const outcome = await api.describe({ ...request, gaps: [] });
    expect(outcome).toMatchObject({ ok: false, error: { code: "invalid_request" } });
    expect(calls).toHaveLength(0);
  });

  it("reports network failures", async () => {
    const { api } = client([]);
    expect(await api.describe(request)).toMatchObject({ ok: false, error: { code: "network" } });
  });

  it("returns null for a missing track and the track otherwise", async () => {
    const track = {
      videoId: "abc",
      mode: "essential",
      pipelineVersion: "v1",
      status: "partial",
      cues: [{ id: "g1000", start: 1, end: 4, text: "A door opens." }],
      costUsd: 0.001,
      updatedAt: "2026-12-01T00:00:00Z",
    };
    const { api, calls } = client([json(404, { error: { code: "not_found" } }), json(200, track)]);
    expect(await api.track("abc", "essential")).toEqual({ ok: true, track: null });
    expect(await api.track("abc", "essential")).toMatchObject({
      ok: true,
      track: { status: "partial" },
    });
    expect(calls[0]?.url).toBe("https://api.example/v1/tracks/abc?mode=essential");
  });
});

describe("createApiClient budget", () => {
  it("parses /v1/budget and reports malformed or failed responses", async () => {
    const budget = {
      spentUsd: 0.5,
      capUsd: 9,
      calls: 120,
      avgCostPerMin: 0.0006,
      minutesDescribed: 40,
    };
    const { api, calls } = client([
      json(200, budget),
      json(200, { spentUsd: "lots" }),
      json(503, { error: { code: "db", message: "down" } }),
    ]);
    expect(await api.budget()).toEqual({ ok: true, budget });
    expect(calls[0]?.url).toBe("https://api.example/v1/budget");
    expect(await api.budget()).toMatchObject({ ok: false, error: { code: "upstream" } });
    expect(await api.budget()).toMatchObject({
      ok: false,
      error: { code: "upstream", httpStatus: 503 },
    });
    expect(await api.budget()).toMatchObject({ ok: false, error: { code: "network" } });
  });
});
