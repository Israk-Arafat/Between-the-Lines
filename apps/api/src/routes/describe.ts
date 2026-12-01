import {
  type DescribeCue,
  DescribeRequest,
  type DescribeResponse,
  enforceWordBudgets,
  type Gap,
  type Pause,
  type RegistryEntry,
  type Usage,
} from "@btl/core";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import {
  estimateCallUsd,
  type Reservation,
  type SpendDenial,
  type SpendGuard,
  secondsUntilUtcMidnight,
} from "../budget.ts";
import { type EmberCall, type EmberClient, EmberError, type EmberResult } from "../ember.ts";
import type { Env } from "../env.ts";
import { PIPELINE_VERSION, type TrackStore } from "../tracks.ts";
import type { UsageRecord, UsageRecorder } from "../usage.ts";

/** 8 frames × 120 KB of JPEG as base64 is ~1.31 MB; the rest of the body is small. */
export const MAX_BODY_BYTES = 1_400_000;
/** The retry asks for this many fewer words than the gap allows, then checks the real budget. */
export const RETRY_WORD_MARGIN = 2;

export interface DescribeDeps {
  ember(env: Env): EmberClient;
  usageRecorder(env: Env): UsageRecorder;
  spendGuard(env: Env): SpendGuard;
  trackStore(env: Env): TrackStore;
}

type ErrorCode =
  | "invalid_json"
  | "invalid_request"
  | "payload_too_large"
  | SpendDenial
  | "rate_limited"
  | "upstream_truncated"
  | "upstream_error"
  | "upstream_timeout";

/** The spend guard refused to reserve budget for a call. */
class SpendDenied extends Error {
  constructor(readonly reason: SpendDenial) {
    super(reason);
  }
}

const errorBody = (code: ErrorCode, message: string, issues?: unknown) => ({
  error: { code, message, ...(issues ? { issues } : {}) },
});

export function describeRoute(deps: DescribeDeps) {
  const route = new Hono<{ Bindings: Env }>();

  route.post(
    "/",
    bodyLimit({
      maxSize: MAX_BODY_BYTES,
      onError: (c) => c.json(errorBody("payload_too_large", "Request body is too large"), 413),
    }),
    async (c) => {
      let json: unknown;
      try {
        json = await c.req.json();
      } catch {
        return c.json(errorBody("invalid_json", "Body must be JSON"), 400);
      }

      const parsed = DescribeRequest.safeParse(json);
      if (!parsed.success) {
        const issues = parsed.error.issues.map(({ path, message, code }) => ({
          path,
          message,
          code,
        }));
        const tooLarge = issues.some(isFrameSizeIssue);
        return tooLarge
          ? c.json(errorBody("payload_too_large", "Too many or too large frames", issues), 413)
          : c.json(errorBody("invalid_request", "Invalid describe request", issues), 400);
      }

      const req = parsed.data;
      if (!(await withinRateLimit(c.env.DESCRIBE_LIMITER, req.installId))) {
        c.header("Retry-After", "60");
        return c.json(errorBody("rate_limited", "Too many describe calls; slow down"), 429);
      }
      const ember = deps.ember(c.env);
      const recorder = deps.usageRecorder(c.env);
      const guard = deps.spendGuard(c.env);
      const calls: EmberCall[] = [];

      /** Reserves budget, calls Ember, then settles the reservation to the billed cost. */
      const call = async (
        attempt: UsageRecord["attempt"],
        body: DescribeRequest,
      ): Promise<EmberResult> => {
        const estimate = estimateCallUsd(body);
        const reserved = await guard.reserve(req.installId, estimate);
        if (!reserved.ok) throw new SpendDenied(reserved.reason);

        const base = {
          route: "describe",
          attempt,
          videoId: req.videoId,
          installId: req.installId,
          mode: req.mode,
        } as const;
        // Unknown failures keep the whole reservation; known outcomes settle to what was billed.
        let billedUsd = estimate;
        try {
          const result = await ember.describe(body);
          billedUsd = result.costUsd;
          calls.push(result);
          await record(recorder, { ...base, ok: true, ...callFields(result) });
          return result;
        } catch (err) {
          if (err instanceof EmberError) {
            billedUsd = err.call?.costUsd ?? 0;
            if (err.call) calls.push(err.call);
            await record(recorder, {
              ...base,
              ok: false,
              error: err.kind,
              ...(err.call ? callFields(err.call) : unbilled(err.latencyMs)),
            });
          }
          throw err;
        } finally {
          await settle(guard, reserved.reservation, billedUsd);
        }
      };

      let first: EmberResult;
      try {
        first = await call("initial", req);
      } catch (err) {
        if (err instanceof SpendDenied) return spendDenied(c, err.reason);
        if (!(err instanceof EmberError)) throw err;
        console.warn(`describe: Ember ${err.kind} for video ${req.videoId}`);
        return c.json(upstreamError(err), upstreamStatus(err));
      }

      const budget = enforceWordBudgets(first.output, req.gaps);
      let cues = budget.cues;
      const registry: RegistryEntry[] = [...first.output.registry];

      if (budget.overBudget.length > 0) {
        const retryGaps = req.gaps.filter((gap) => budget.overBudget.includes(gap.id));
        try {
          const retry = await call("retry", { ...req, gaps: retryGaps.map(tighten) });
          // Judge rewrites against the real budget; anything still too long is dropped.
          cues = mergeCues(cues, enforceWordBudgets(retry.output, retryGaps).cues);
          registry.push(...retry.output.registry);
        } catch (err) {
          if (err instanceof SpendDenied) {
            console.warn(`describe: retry skipped (${err.reason}) for video ${req.videoId}`);
          } else if (err instanceof EmberError) {
            console.warn(`describe: retry Ember ${err.kind} for video ${req.videoId}`);
          } else {
            throw err;
          }
        }
      }

      const response: DescribeResponse = {
        cues,
        registry,
        pause: normalizePause(first.output.pause, req.frames.length),
        usage: sumUsage(calls),
        costUsd: calls.reduce((sum, c) => sum + c.costUsd, 0),
      };
      await appendTrack(deps.trackStore(c.env), req, response);
      return c.json(response);
    },
  );

  return route;
}

/** Caches the cues for later viewers; a cache failure never fails the describe call. */
async function appendTrack(store: TrackStore, req: DescribeRequest, res: DescribeResponse) {
  try {
    await store.append(
      { videoId: req.videoId, mode: req.mode, pipelineVersion: PIPELINE_VERSION },
      res.cues.map(({ gapId, start, end, text, priority }) => ({
        id: gapId,
        start,
        end,
        text,
        priority,
      })),
      res.costUsd,
    );
  } catch (err) {
    console.error("describe: track append failed", err instanceof Error ? err.message : err);
  }
}

function isFrameSizeIssue(issue: { path: PropertyKey[]; message: string; code: string }): boolean {
  if (issue.path[0] !== "frames") return false;
  return issue.path.length === 1
    ? issue.code === "too_big"
    : issue.message === "Frame is too large";
}

function tighten(gap: Gap): Gap {
  return { ...gap, maxWords: Math.max(1, gap.maxWords - RETRY_WORD_MARGIN) };
}

function mergeCues(a: DescribeCue[], b: DescribeCue[]): DescribeCue[] {
  const taken = new Set(a.map((cue) => cue.gapId));
  return [...a, ...b.filter((cue) => !taken.has(cue.gapId))].sort((x, y) => x.start - y.start);
}

/** A pause must point at a real keyframe; a pause that isn't needed carries no payload. */
function normalizePause(pause: Pause, frameCount: number): Pause {
  const text = pause.text.trim();
  if (!pause.needed || !text) return { needed: false, afterFrame: -1, text: "" };
  const afterFrame = Math.min(Math.max(0, pause.afterFrame), frameCount - 1);
  return { needed: true, afterFrame, text };
}

function sumUsage(calls: EmberCall[]): Usage {
  return calls.reduce<Usage>(
    (sum, { usage }) => ({
      inputTokens: sum.inputTokens + usage.inputTokens,
      cachedTokens: sum.cachedTokens + usage.cachedTokens,
      outputTokens: sum.outputTokens + usage.outputTokens,
    }),
    { inputTokens: 0, cachedTokens: 0, outputTokens: 0 },
  );
}

function callFields(call: EmberCall) {
  const { usage, reasoningTokens, costUsd, latencyMs } = call;
  return { usage, reasoningTokens, costUsd, latencyMs };
}

function unbilled(latencyMs: number) {
  return {
    usage: { inputTokens: 0, cachedTokens: 0, outputTokens: 0 },
    reasoningTokens: 0,
    costUsd: 0,
    latencyMs,
  };
}

async function record(recorder: UsageRecorder, entry: UsageRecord): Promise<void> {
  try {
    await recorder.record(entry);
  } catch (err) {
    console.error("describe: usage recorder failed", err instanceof Error ? err.message : err);
  }
}

/**
 * 30 calls per minute per install via the Workers Rate Limiting binding. Fails open when the
 * binding is missing or errors; the spend guard still caps cost.
 */
async function withinRateLimit(limiter: RateLimit | undefined, installId: string) {
  if (!limiter) return true;
  try {
    return (await limiter.limit({ key: installId })).success;
  } catch (err) {
    console.error("describe: rate limiter failed", err instanceof Error ? err.message : err);
    return true;
  }
}

/** A failed settle leaves the (larger) estimate charged, which errs on the side of the cap. */
async function settle(guard: SpendGuard, reservation: Reservation, billedUsd: number) {
  try {
    await guard.settle(reservation, billedUsd);
  } catch (err) {
    console.error("describe: settling spend failed", err instanceof Error ? err.message : err);
  }
}

function spendDenied(c: Context<{ Bindings: Env }>, reason: SpendDenial) {
  if (reason === "budget_exhausted") {
    return c.json(errorBody(reason, "The project's Ember budget is used up"), 402);
  }
  c.header("Retry-After", String(secondsUntilUtcMidnight(new Date())));
  return c.json(errorBody(reason, "This install's daily describe quota is used up"), 429);
}

function upstreamStatus(err: EmberError): ContentfulStatusCode {
  return err.kind === "timeout" ? 504 : 502;
}

function upstreamError(err: EmberError) {
  switch (err.kind) {
    case "truncated":
      return errorBody("upstream_truncated", "Ember ran out of output tokens; try fewer gaps");
    case "timeout":
      return errorBody("upstream_timeout", "Ember did not respond in time");
    default:
      return errorBody("upstream_error", `Ember call failed (${err.kind})`);
  }
}
