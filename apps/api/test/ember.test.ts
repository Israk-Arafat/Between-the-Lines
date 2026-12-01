import { costUsd, promptCacheKey } from "@btl/core";
import { describe, expect, it } from "vitest";
import { createEmberClient, EmberError } from "../src/ember.ts";
import { describeOutput, describeRequest, responsesBody } from "./fixtures.ts";

interface Captured {
  url: string;
  headers: Headers;
  body: Record<string, unknown>;
}

function fakeFetch(status: number, body: unknown, captured: Captured[] = []): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    captured.push({
      url: String(input),
      headers: new Headers(init?.headers),
      body: JSON.parse(String(init?.body)),
    });
    return new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
}

const client = (fetchImpl: typeof fetch) =>
  createEmberClient({ apiKey: "test-key", fetch: fetchImpl, maxRetries: 0 });

async function rejection(promise: Promise<unknown>): Promise<EmberError> {
  const err = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(EmberError);
  return err as EmberError;
}

describe("createEmberClient", () => {
  it("sends the core describe body to Meta and parses, prices and times the result", async () => {
    const captured: Captured[] = [];
    const ember = client(fakeFetch(200, responsesBody(describeOutput()), captured));

    const result = await ember.describe(describeRequest());

    expect(captured[0]?.url).toBe("https://api.meta.ai/v1/responses");
    expect(captured[0]?.headers.get("authorization")).toBe("Bearer test-key");
    expect(captured[0]?.body).toMatchObject({
      model: "muse-ember-1.0",
      reasoning: { effort: "minimal" },
      max_output_tokens: 700,
      store: false,
      prompt_cache_key: promptCacheKey("essential"),
      prompt_cache_retention: "24h",
      text: { format: { type: "json_schema", name: "describe" } },
    });
    expect(result.output).toEqual(describeOutput());
    expect(result.usage).toEqual({ inputTokens: 2000, cachedTokens: 1400, outputTokens: 400 });
    expect(result.reasoningTokens).toBe(220);
    expect(result.costUsd).toBeCloseTo(costUsd(result.usage), 12);
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it("throws a billed truncated error when max_output_tokens is hit", async () => {
    const body = responsesBody(null, {
      status: "incomplete",
      incompleteReason: "max_output_tokens",
      text: '{"cues":[{"gapId":"g1',
    });
    const err = await rejection(client(fakeFetch(200, body)).describe(describeRequest()));

    expect(err.kind).toBe("truncated");
    expect(err.call?.usage.outputTokens).toBe(400);
    expect(err.call?.costUsd).toBeGreaterThan(0);
  });

  it("reports other incomplete reasons separately", async () => {
    const body = responsesBody(null, { status: "incomplete", incompleteReason: "content_filter" });
    const err = await rejection(client(fakeFetch(200, body)).describe(describeRequest()));
    expect(err.kind).toBe("incomplete");
  });

  it("rejects output that does not match DescribeOutput", async () => {
    const body = responsesBody(null, { text: '{"cues":"nope"}' });
    const err = await rejection(client(fakeFetch(200, body)).describe(describeRequest()));
    expect(err.kind).toBe("invalid_output");
    expect(err.call?.usage.inputTokens).toBe(2000);
  });

  it("maps API errors to unbilled upstream errors without echoing the key", async () => {
    const err = await rejection(
      client(fakeFetch(500, { error: { message: "boom" } })).describe(describeRequest()),
    );
    expect(err.kind).toBe("upstream");
    expect(err.status).toBe(500);
    expect(err.call).toBeUndefined();
    expect(err.message).not.toContain("test-key");
  });

  it("refuses to build a client without a key", () => {
    expect(() => createEmberClient({ apiKey: "" })).toThrow(/MODEL_API_KEY/);
  });
});
