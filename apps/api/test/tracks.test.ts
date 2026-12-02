import {
  costUsd,
  type DescribeOutput,
  type DescribeRequest,
  PROMPT_VERSION,
  Track,
} from "@btl/core";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { EmberError, type EmberResult } from "../src/ember.ts";
import type { Env } from "../src/env.ts";
import { useD1 } from "./d1.ts";
import { describeOutput, describeRequest } from "./fixtures.ts";

const USAGE = { inputTokens: 2000, cachedTokens: 1400, outputTokens: 400 };
const result = (output: DescribeOutput): EmberResult => ({
  usage: USAGE,
  reasoningTokens: 200,
  costUsd: costUsd(USAGE),
  latencyMs: 1000,
  output,
});

const d1 = useD1();
let env: Env;
let script: Array<EmberResult | EmberError>;
const app = createApp({
  ember: () => ({
    async describe() {
      const next = script.shift();
      if (!next) throw new Error("unexpected Ember call");
      if (next instanceof EmberError) throw next;
      return next;
    },
  }),
});
beforeEach(async () => {
  env = { MODEL_API_KEY: "test-key", DB: await d1.reset() };
  script = [];
});

const describeCall = (output: DescribeOutput, req: Partial<DescribeRequest> = {}) => {
  script.push(result(output));
  return app.request(
    "/v1/describe",
    { method: "POST", body: JSON.stringify(describeRequest(req)) },
    env,
  );
};
const get = (path: string, headers: Record<string, string> = {}) =>
  app.request(path, { headers }, env);

describe("track cache", () => {
  it("serves a pinned pipeline version and rejects a malformed one", async () => {
    await describeCall(describeOutput());
    expect((await get(`/v1/tracks/tears-of-steel?version=${PROMPT_VERSION}`)).status).toBe(200);
    expect((await get("/v1/tracks/tears-of-steel?version=v1")).status).toBe(404);
    expect((await get("/v1/tracks/tears-of-steel?version=latest")).status).toBe(400);
  });

  it("returns 404 before a video has been described", async () => {
    const res = await get("/v1/tracks/tears-of-steel");
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: { code: "not_found" } });
  });

  it("appends described cues, replacing a re-described gap, sorted by time", async () => {
    await describeCall(describeOutput());
    await describeCall(
      describeOutput({
        cues: [
          { gapId: "g8000", text: "Soldiers lower their rifles.", priority: "essential" },
          { gapId: "g20000", text: "A door slams.", priority: "helpful" },
        ],
      }),
      {
        gaps: [
          { id: "g8000", start: 8, end: 11, maxWords: 5 },
          { id: "g20000", start: 20, end: 22, maxWords: 4 },
        ],
      },
    );

    const res = await get("/v1/tracks/tears-of-steel?mode=essential");
    expect(res.status).toBe(200);
    const track = Track.parse(await res.json());
    expect(track).toMatchObject({
      videoId: "tears-of-steel",
      mode: "essential",
      pipelineVersion: PROMPT_VERSION,
      status: "partial",
    });
    expect(track.cues).toEqual([
      { id: "g1000", start: 1, end: 4, text: "A robot stands on a bridge.", priority: "essential" },
      {
        id: "g8000",
        start: 8,
        end: 11,
        text: "Soldiers lower their rifles.",
        priority: "essential",
      },
      { id: "g20000", start: 20, end: 22, text: "A door slams.", priority: "helpful" },
    ]);
    expect(track.costUsd).toBeCloseTo(2 * costUsd(USAGE), 12);
    expect(track.vtt).toContain("00:00:20.000 --> 00:00:22.000");
  });

  it("serves WebVTT for Accept: text/vtt or ?format=vtt", async () => {
    await describeCall(describeOutput());
    const expected = [
      "WEBVTT",
      "",
      "g1000",
      "00:00:01.000 --> 00:00:04.000",
      "A robot stands on a bridge.",
      "",
      "g8000",
      "00:00:08.000 --> 00:00:11.000",
      "Soldiers raise their rifles.",
      "",
    ].join("\n");

    for (const res of [
      await get("/v1/tracks/tears-of-steel", { Accept: "text/vtt" }),
      await get("/v1/tracks/tears-of-steel?format=vtt"),
    ]) {
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("text/vtt; charset=utf-8");
      expect(await res.text()).toBe(expected);
    }
  });

  it("keeps modes apart and rejects unknown modes", async () => {
    await describeCall(describeOutput());
    expect((await get("/v1/tracks/tears-of-steel?mode=cinematic")).status).toBe(404);
    expect((await get("/v1/tracks/tears-of-steel?mode=loud")).status).toBe(400);
  });

  it("does not create a track when Ember fails or returns no cues", async () => {
    script.push(new EmberError("upstream", "down", { latencyMs: 5 }));
    await app.request(
      "/v1/describe",
      { method: "POST", body: JSON.stringify(describeRequest()) },
      env,
    );
    await describeCall(describeOutput({ cues: [] }));
    expect((await get("/v1/tracks/tears-of-steel")).status).toBe(404);
  });

  it("marks a track complete and stops appending to it", async () => {
    await describeCall(describeOutput());
    const done = await app.request(
      "/v1/tracks/tears-of-steel/complete?mode=essential",
      { method: "POST" },
      env,
    );
    expect(done.status).toBe(200);
    expect(await done.json()).toMatchObject({ status: "complete" });

    await describeCall(
      describeOutput({
        cues: [{ gapId: "g20000", text: "A door slams.", priority: "helpful" }],
      }),
      { gaps: [{ id: "g20000", start: 20, end: 22, maxWords: 4 }] },
    );
    const res = await get("/v1/tracks/tears-of-steel");
    expect(res.headers.get("cache-control")).toBe("public, max-age=300");
    expect(Track.parse(await res.json()).cues.map((c) => c.id)).toEqual(["g1000", "g8000"]);

    const missing = await app.request("/v1/tracks/nope/complete", { method: "POST" }, env);
    expect(missing.status).toBe(404);
  });
});
