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
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { type EmberCall, type EmberClient, EmberError, type EmberResult } from "../ember.ts";
import type { Env } from "../env.ts";
import type { UsageRecord, UsageRecorder } from "../usage.ts";

/** 8 frames × 120 KB of JPEG as base64 is ~1.31 MB; the rest of the body is small. */
export const MAX_BODY_BYTES = 1_400_000;
/** The retry asks for this many fewer words than the gap allows, then checks the real budget. */
export const RETRY_WORD_MARGIN = 2;

export interface DescribeDeps {
  ember(env: Env): EmberClient;
  usageRecorder(env: Env): UsageRecorder;
}

type ErrorCode =
  | "invalid_json"
  | "invalid_request"
  | "payload_too_large"
  | "upstream_truncated"
  | "upstream_error"
  | "upstream_timeout";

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
      const ember = deps.ember(c.env);
      const recorder = deps.usageRecorder(c.env);
      const calls: EmberCall[] = [];

      const call = async (
        attempt: UsageRecord["attempt"],
        body: DescribeRequest,
      ): Promise<EmberResult> => {
        const base = {
          route: "describe",
          attempt,
          videoId: req.videoId,
          installId: req.installId,
          mode: req.mode,
        } as const;
        try {
          const result = await ember.describe(body);
          calls.push(result);
          await record(recorder, { ...base, ok: true, ...callFields(result) });
          return result;
        } catch (err) {
          if (err instanceof EmberError) {
            if (err.call) calls.push(err.call);
            await record(recorder, {
              ...base,
              ok: false,
              error: err.kind,
              ...(err.call ? callFields(err.call) : unbilled(err.latencyMs)),
            });
          }
          throw err;
        }
      };

      let first: EmberResult;
      try {
        first = await call("initial", req);
      } catch (err) {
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
          if (!(err instanceof EmberError)) throw err;
          console.warn(`describe: retry Ember ${err.kind} for video ${req.videoId}`);
        }
      }

      const response: DescribeResponse = {
        cues,
        registry,
        pause: normalizePause(first.output.pause, req.frames.length),
        usage: sumUsage(calls),
        costUsd: calls.reduce((sum, c) => sum + c.costUsd, 0),
      };
      return c.json(response);
    },
  );

  return route;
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
