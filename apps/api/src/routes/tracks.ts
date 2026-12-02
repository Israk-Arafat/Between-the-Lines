import { DescribeMode, type Track, toWebVtt } from "@btl/core";
import { type Context, Hono } from "hono";
import type { Env } from "../env.ts";
import { PIPELINE_VERSION, type TrackKey, type TrackStore } from "../tracks.ts";

export interface TracksDeps {
  trackStore(env: Env): TrackStore;
}

type Ctx = Context<{ Bindings: Env }>;

const errorBody = (code: string, message: string) => ({ error: { code, message } });

export function tracksRoute(deps: TracksDeps) {
  const route = new Hono<{ Bindings: Env }>();

  /** `?mode=` (default `essential`); WebVTT with `Accept: text/vtt` or `?format=vtt`, else JSON. */
  route.get("/:videoId", async (c) => {
    const key = trackKey(c);
    if (!key) return c.json(errorBody("invalid_request", "Invalid videoId or mode"), 400);

    const track = await deps.trackStore(c.env).get(key);
    c.header("Vary", "Accept");
    if (!track) return c.json(errorBody("not_found", "No track for this video and mode"), 404);

    c.header("Cache-Control", track.status === "complete" ? "public, max-age=300" : "no-cache");
    const vtt = toWebVtt(track.cues);
    if (wantsVtt(c)) {
      return c.body(vtt, 200, { "Content-Type": "text/vtt; charset=utf-8" });
    }
    return c.json({ ...track, vtt } satisfies Track);
  });

  /** Marks a track as finished so it stops changing; idempotent. */
  route.post("/:videoId/complete", async (c) => {
    const key = trackKey(c);
    if (!key) return c.json(errorBody("invalid_request", "Invalid videoId or mode"), 400);

    const store = deps.trackStore(c.env);
    if (!(await store.complete(key))) {
      return c.json(errorBody("not_found", "No track for this video and mode"), 404);
    }
    const track = await store.get(key);
    return c.json(track);
  });

  return route;
}

function trackKey(c: Ctx): TrackKey | null {
  const videoId = c.req.param("videoId") ?? "";
  const mode = DescribeMode.safeParse(c.req.query("mode") ?? "essential");
  // `?version=` pins a pipeline version, so a published library keeps working across prompt bumps.
  const version = c.req.query("version") ?? PIPELINE_VERSION;
  if (!videoId || videoId.length > 64 || !mode.success || !/^v\d{1,3}$/.test(version)) return null;
  return { videoId, mode: mode.data, pipelineVersion: version };
}

function wantsVtt(c: Ctx): boolean {
  const format = c.req.query("format");
  if (format) return format === "vtt";
  return (c.req.header("Accept") ?? "").includes("text/vtt");
}
