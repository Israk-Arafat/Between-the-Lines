import {
  costUsd,
  type DescribeOutput,
  type DescribeRequest,
  DescribeResponse,
  MAX_FRAME_BYTES,
  type Usage,
} from "@btl/core";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { type EmberCall, type EmberClient, EmberError, type EmberResult } from "../src/ember.ts";
import type { Env } from "../src/env.ts";
import type { UsageRecord } from "../src/usage.ts";
import { useD1 } from "./d1.ts";
import { describeOutput, describeRequest, TINY_JPEG } from "./fixtures.ts";

const d1 = useD1();
let ENV: Env;
beforeEach(async () => {
  ENV = { MODEL_API_KEY: "test-key", DB: await d1.reset() };
});

function emberCall(usage: Usage, latencyMs = 1500): EmberCall {
  return { usage, reasoningTokens: 200, costUsd: costUsd(usage), latencyMs };
}

const FIRST_USAGE = { inputTokens: 2000, cachedTokens: 1400, outputTokens: 400 };
const RETRY_USAGE = { inputTokens: 1900, cachedTokens: 1400, outputTokens: 300 };

const result = (output: DescribeOutput, usage = FIRST_USAGE): EmberResult => ({
  ...emberCall(usage),
  output,
});

/** Replays scripted Ember outcomes in order and records what was asked. */
function harness(...script: Array<EmberResult | EmberError>) {
  const requests: DescribeRequest[] = [];
  const records: UsageRecord[] = [];
  const ember: EmberClient = {
    async describe(req) {
      requests.push(req);
      const next = script.shift();
      if (!next) throw new Error("unexpected Ember call");
      if (next instanceof EmberError) throw next;
      return next;
    },
  };
  const app = createApp({
    ember: () => ember,
    usageRecorder: () => ({
      async record(entry) {
        records.push(entry);
      },
    }),
  });
  const post = (body: unknown) =>
    app.request(
      "/v1/describe",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: typeof body === "string" ? body : JSON.stringify(body),
      },
      ENV,
    );
  return { post, requests, records };
}

describe("POST /v1/describe", () => {
  it("returns cues placed in their gaps, registry updates, pause, usage and cost", async () => {
    const { post, requests, records } = harness(result(describeOutput()));

    const res = await post(describeRequest());

    expect(res.status).toBe(200);
    const body = DescribeResponse.parse(await res.json());
    expect(body.cues).toEqual([
      {
        gapId: "g1000",
        start: 1,
        end: 4,
        text: "A robot stands on a bridge.",
        priority: "essential",
      },
      {
        gapId: "g8000",
        start: 8,
        end: 11,
        text: "Soldiers raise their rifles.",
        priority: "helpful",
      },
    ]);
    expect(body.registry).toEqual([{ key: "robot", value: "giant robot on bridge" }]);
    expect(body.pause).toEqual({ needed: false, afterFrame: -1, text: "" });
    expect(body.usage).toEqual(FIRST_USAGE);
    expect(body.costUsd).toBeCloseTo(costUsd(FIRST_USAGE), 12);
    expect(requests).toHaveLength(1);
    expect(records).toEqual([
      expect.objectContaining({
        attempt: "initial",
        ok: true,
        videoId: "tears-of-steel",
        installId: "install-1234",
        mode: "essential",
        usage: FIRST_USAGE,
      }),
    ]);
  });

  it("rejects invalid JSON and schema errors with 400 without calling Ember", async () => {
    const { post, requests } = harness();

    const bad = await post("{not json");
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({ error: { code: "invalid_json" } });

    const invalid = await post(describeRequest({ gaps: [], installId: "x" }));
    expect(invalid.status).toBe(400);
    const body = (await invalid.json()) as {
      error: { code: string; issues: { path: string[] }[] };
    };
    expect(body.error.code).toBe("invalid_request");
    expect(body.error.issues.map((i) => i.path[0])).toEqual(
      expect.arrayContaining(["gaps", "installId"]),
    );
    expect(requests).toHaveLength(0);
  });

  it("rejects oversized or too many frames with 413", async () => {
    const { post, requests } = harness();
    const bigFrame = `data:image/jpeg;base64,${"A".repeat(Math.ceil(MAX_FRAME_BYTES / 3) * 4 + 4)}`;

    const big = await post(describeRequest({ frames: [{ time: 0, image: bigFrame }] }));
    expect(big.status).toBe(413);
    expect(await big.json()).toMatchObject({ error: { code: "payload_too_large" } });

    const many = Array.from({ length: 9 }, (_, i) => ({ time: i, image: TINY_JPEG }));
    expect((await post(describeRequest({ frames: many }))).status).toBe(413);
    expect(requests).toHaveLength(0);
  });

  it("rejects bodies over the byte limit with 413", async () => {
    const { post } = harness();
    const res = await post(describeRequest({ captions: "x".repeat(1_500_000) }));
    expect(res.status).toBe(413);
  });

  it("retries over-budget gaps once with a tighter budget and merges the rewrite", async () => {
    const long = "A towering robot slowly lifts its enormous arm over the bridge.";
    const { post, requests, records } = harness(
      result(
        describeOutput({
          cues: [
            { gapId: "g1000", text: long, priority: "essential" },
            { gapId: "g8000", text: "Soldiers raise their rifles.", priority: "helpful" },
          ],
        }),
      ),
      result(
        describeOutput({
          cues: [{ gapId: "g1000", text: "The robot raises its arm.", priority: "essential" }],
          registry: [{ key: "said", value: "robot arm raised" }],
        }),
        RETRY_USAGE,
      ),
    );

    const res = await post(describeRequest());
    const body = DescribeResponse.parse(await res.json());

    expect(requests).toHaveLength(2);
    expect(requests[1]?.gaps).toEqual([{ id: "g1000", start: 1, end: 4, maxWords: 4 }]);
    expect(requests[1]?.frames).toEqual(requests[0]?.frames);
    expect(body.cues.map((c) => [c.gapId, c.text])).toEqual([
      ["g1000", "The robot raises its arm."],
      ["g8000", "Soldiers raise their rifles."],
    ]);
    expect(body.registry).toEqual([
      { key: "robot", value: "giant robot on bridge" },
      { key: "said", value: "robot arm raised" },
    ]);
    expect(body.usage).toEqual({ inputTokens: 3900, cachedTokens: 2800, outputTokens: 700 });
    expect(body.costUsd).toBeCloseTo(costUsd(FIRST_USAGE) + costUsd(RETRY_USAGE), 12);
    expect(records.map((r) => [r.attempt, r.ok])).toEqual([
      ["initial", true],
      ["retry", true],
    ]);
  });

  it("drops cues that are still over budget after the retry", async () => {
    const long = "A towering robot slowly lifts its enormous arm over the bridge.";
    const overOutput = describeOutput({
      cues: [{ gapId: "g1000", text: long, priority: "essential" }],
    });
    const { post, requests } = harness(result(overOutput), result(overOutput, RETRY_USAGE));

    const body = DescribeResponse.parse(await (await post(describeRequest())).json());

    expect(requests).toHaveLength(2);
    expect(body.cues).toEqual([]);
    expect(body.usage.outputTokens).toBe(700);
  });

  it("keeps first-pass cues and counts billed usage when the retry is truncated", async () => {
    const { post, records } = harness(
      result(
        describeOutput({
          cues: [
            {
              gapId: "g1000",
              text: "One two three four five six seven eight.",
              priority: "essential",
            },
            { gapId: "g8000", text: "Soldiers raise their rifles.", priority: "helpful" },
          ],
        }),
      ),
      new EmberError("truncated", "incomplete", {
        call: emberCall({ inputTokens: 1900, cachedTokens: 0, outputTokens: 700 }),
        latencyMs: 2000,
      }),
    );

    const res = await post(describeRequest());
    const body = DescribeResponse.parse(await res.json());

    expect(res.status).toBe(200);
    expect(body.cues.map((c) => c.gapId)).toEqual(["g8000"]);
    expect(body.usage.outputTokens).toBe(1100);
    expect(records.at(-1)).toMatchObject({ attempt: "retry", ok: false, error: "truncated" });
  });

  it("maps a truncated first call to 502 and still records its billed usage", async () => {
    const { post, records } = harness(
      new EmberError("truncated", "incomplete", { call: emberCall(FIRST_USAGE), latencyMs: 1500 }),
    );

    const res = await post(describeRequest());

    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ error: { code: "upstream_truncated" } });
    expect(records).toEqual([
      expect.objectContaining({ ok: false, error: "truncated", usage: FIRST_USAGE }),
    ]);
  });

  it("maps upstream errors to 502 and timeouts to 504", async () => {
    const upstream = harness(new EmberError("upstream", "down", { status: 500, latencyMs: 10 }));
    const res = await upstream.post(describeRequest());
    expect(res.status).toBe(502);
    expect(upstream.records[0]).toMatchObject({ ok: false, costUsd: 0 });

    const timeout = harness(new EmberError("timeout", "slow", { latencyMs: 20_000 }));
    expect((await timeout.post(describeRequest())).status).toBe(504);
  });

  it("clamps a pause to a real keyframe", async () => {
    const { post } = harness(
      result(
        describeOutput({ pause: { needed: true, afterFrame: 7, text: " A note is passed. " } }),
      ),
    );
    const body = DescribeResponse.parse(await (await post(describeRequest())).json());
    expect(body.pause).toEqual({ needed: true, afterFrame: 1, text: "A note is passed." });
  });

  it("does not fail the request when the usage recorder throws", async () => {
    const app = createApp({
      ember: () => ({ describe: async () => result(describeOutput()) }),
      usageRecorder: () => ({
        record: async () => {
          throw new Error("db down");
        },
      }),
    });
    const res = await app.request(
      "/v1/describe",
      { method: "POST", body: JSON.stringify(describeRequest()) },
      ENV,
    );
    expect(res.status).toBe(200);
  });
});
