/**
 * The only module that talks to Meta. Sends one describe request to Muse Ember through the official
 * openai SDK pointed at Meta's Responses endpoint, then parses, prices and times the result.
 * Never logs or echoes the API key or frame data.
 */
import {
  buildDescribeBody,
  costUsd,
  DescribeOutput,
  type DescribeRequest,
  type ResponsesUsage,
  toUsage,
  type Usage,
} from "@btl/core";
import OpenAI from "openai";

export const META_BASE_URL = "https://api.meta.ai/v1";
/** Live mode asks ~4 s ahead of a gap; 8-frame offline calls can take longer. */
export const EMBER_TIMEOUT_MS = 20_000;
/** One SDK retry on 429/5xx/connection errors; failed attempts are not billed. */
export const EMBER_MAX_RETRIES = 1;

/** What one billed Ember call cost. */
export interface EmberCall {
  usage: Usage;
  /** Subset of `usage.outputTokens` spent on reasoning. */
  reasoningTokens: number;
  costUsd: number;
  latencyMs: number;
}

export interface EmberResult extends EmberCall {
  output: DescribeOutput;
}

export interface EmberClient {
  describe(req: DescribeRequest): Promise<EmberResult>;
}

/**
 * - `truncated`: hit `max_output_tokens` (billed).
 * - `incomplete`: stopped for another reason, e.g. a content filter (billed).
 * - `invalid_output`: completed but not valid `DescribeOutput` JSON (billed).
 * - `upstream`: Meta returned an error or was unreachable (not billed).
 * - `timeout`: no response within {@link EMBER_TIMEOUT_MS} (not billed).
 */
export type EmberErrorKind = "truncated" | "incomplete" | "invalid_output" | "upstream" | "timeout";

export class EmberError extends Error {
  override readonly name = "EmberError";
  readonly kind: EmberErrorKind;
  /** HTTP status from Meta, for `upstream` errors. */
  readonly status: number | undefined;
  /** Usage of the failed call when Meta billed it. */
  readonly call: EmberCall | undefined;
  readonly latencyMs: number;

  constructor(
    kind: EmberErrorKind,
    message: string,
    options: { status?: number; call?: EmberCall; latencyMs: number },
  ) {
    super(message);
    this.kind = kind;
    this.status = options.status;
    this.call = options.call;
    this.latencyMs = options.latencyMs;
  }
}

export interface EmberClientOptions {
  apiKey: string;
  baseURL?: string;
  /** Injected in tests. */
  fetch?: typeof fetch;
  timeoutMs?: number;
  maxRetries?: number;
}

export function createEmberClient(options: EmberClientOptions): EmberClient {
  if (!options.apiKey) throw new Error("MODEL_API_KEY is not configured");
  const client = new OpenAI({
    apiKey: options.apiKey,
    baseURL: options.baseURL ?? META_BASE_URL,
    timeout: options.timeoutMs ?? EMBER_TIMEOUT_MS,
    maxRetries: options.maxRetries ?? EMBER_MAX_RETRIES,
    ...(options.fetch ? { fetch: options.fetch } : {}),
  });

  return {
    async describe(req) {
      const started = Date.now();
      let res: OpenAI.Responses.Response;
      try {
        res = await client.responses.create(buildDescribeBody(req));
      } catch (err) {
        throw toEmberError(err, Date.now() - started);
      }
      const latencyMs = Date.now() - started;
      const call = callFrom(res.usage, latencyMs);

      if (res.status === "incomplete") {
        const reason = res.incomplete_details?.reason ?? "unknown";
        throw new EmberError(
          reason === "max_output_tokens" ? "truncated" : "incomplete",
          `Ember response incomplete: ${reason}`,
          { call, latencyMs },
        );
      }
      if (res.status && res.status !== "completed") {
        throw new EmberError("upstream", `Ember response status: ${res.status}`, {
          call,
          latencyMs,
        });
      }

      const output = parseOutput(res.output_text);
      if (!output) {
        throw new EmberError("invalid_output", "Ember returned output that is not DescribeOutput", {
          call,
          latencyMs,
        });
      }
      return { ...call, output };
    },
  };
}

function callFrom(raw: ResponsesUsage | null | undefined, latencyMs: number): EmberCall {
  const usage = raw ? toUsage(raw) : { inputTokens: 0, cachedTokens: 0, outputTokens: 0 };
  return {
    usage,
    reasoningTokens: raw?.output_tokens_details?.reasoning_tokens ?? 0,
    costUsd: costUsd(usage),
    latencyMs,
  };
}

function parseOutput(text: string): DescribeOutput | null {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return null;
  }
  const parsed = DescribeOutput.safeParse(json);
  return parsed.success ? parsed.data : null;
}

function toEmberError(err: unknown, latencyMs: number): EmberError {
  if (err instanceof OpenAI.APIConnectionTimeoutError) {
    return new EmberError("timeout", "Ember request timed out", { latencyMs });
  }
  if (err instanceof OpenAI.APIError) {
    const status = typeof err.status === "number" ? err.status : undefined;
    // SDK messages carry Meta's error text, never the request body; cap the length anyway.
    const message = `Ember request failed${status ? ` (${status})` : ""}: ${err.message}`.slice(
      0,
      300,
    );
    return new EmberError("upstream", message, { ...(status ? { status } : {}), latencyMs });
  }
  return new EmberError("upstream", "Ember request failed", { latencyMs });
}
