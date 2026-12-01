import {
  BudgetStatus,
  type BudgetStatus as BudgetStatusT,
  type DescribeMode,
  DescribeRequest,
  DescribeResponse,
  type DescribeResponse as DescribeResponseT,
  Track,
  type Track as TrackT,
} from "@btl/core";

export const DEPLOYED_API = "https://between-the-lines-api.nhnihal100200.workers.dev";
export const LOCAL_API = "http://localhost:8787";

/** Typed API failure, for the side panel to show. */
export type ApiErrorCode =
  | "budget_exhausted" // 402: the project's global cap is spent
  | "install_quota" // 429: this install's daily allowance is spent
  | "rate_limited" // 429: too many calls a minute
  | "invalid_request" // 400/413 or a request that fails validation locally
  | "upstream" // 5xx: Ember failed or timed out
  | "network" // fetch threw (offline, DNS, CORS…)
  | "unknown";

export interface ApiError {
  code: ApiErrorCode;
  /** The server's own code, e.g. `upstream_timeout`. */
  serverCode?: string;
  httpStatus?: number;
  message: string;
  /** `Date.now()` ms before which calls are refused locally without touching the network. */
  retryAt?: number;
}

/** A describe request from the content script; the background adds the install id. */
export type LiveDescribeRequest = Omit<DescribeRequest, "installId">;

export type DescribeOutcome =
  | { ok: true; response: DescribeResponseT; latencyMs: number }
  | { ok: false; error: ApiError };

/** `track` is null when the API has no track for the video and mode (404). */
export type TrackOutcome = { ok: true; track: TrackT | null } | { ok: false; error: ApiError };

export type BudgetOutcome = { ok: true; budget: BudgetStatusT } | { ok: false; error: ApiError };

/** After a 402 the global budget will not come back during a viewing session. */
const BUDGET_BACKOFF_MS = 10 * 60_000;
const DEFAULT_RATE_BACKOFF_MS = 60_000;

/** `Retry-After` as seconds or an HTTP date → absolute ms, or undefined. */
export function parseRetryAfter(header: string | null, now: number): number | undefined {
  if (!header) return undefined;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return now + Math.max(0, seconds) * 1000;
  const date = Date.parse(header);
  return Number.isFinite(date) ? date : undefined;
}

/** Maps an error response to a typed `ApiError`. */
export function toApiError(
  status: number,
  body: unknown,
  retryAfter: string | null,
  now: number,
): ApiError {
  const err = (body as { error?: { code?: unknown; message?: unknown } } | null)?.error;
  const serverCode = typeof err?.code === "string" ? err.code : undefined;
  const message = typeof err?.message === "string" ? err.message : `HTTP ${status}`;
  const base = { httpStatus: status, message, ...(serverCode ? { serverCode } : {}) };
  const retryAt = parseRetryAfter(retryAfter, now);

  if (status === 402 || serverCode === "budget_exhausted") {
    return { ...base, code: "budget_exhausted", retryAt: retryAt ?? now + BUDGET_BACKOFF_MS };
  }
  if (status === 429) {
    const code = serverCode === "install_quota" ? "install_quota" : "rate_limited";
    return { ...base, code, retryAt: retryAt ?? now + DEFAULT_RATE_BACKOFF_MS };
  }
  if (status >= 500) return { ...base, code: "upstream" };
  if (status === 400 || status === 413) return { ...base, code: "invalid_request" };
  return { ...base, code: "unknown" };
}

export interface ApiClientOptions {
  baseUrl: () => Promise<string> | string;
  installId: () => Promise<string> | string;
  fetch?: typeof fetch;
  now?: () => number;
}

export interface ApiClient {
  describe(request: LiveDescribeRequest): Promise<DescribeOutcome>;
  track(videoId: string, mode: DescribeMode): Promise<TrackOutcome>;
  /** `GET /v1/budget`, for the side panel's cost meter. */
  budget(): Promise<BudgetOutcome>;
  /** The active backoff, if calls are currently refused locally. */
  readonly blocked: ApiError | null;
}

/**
 * Talks to the API worker. After a 402 or 429 it refuses describe calls locally until the
 * server's `Retry-After`, so a busy scheduler never hammers the worker.
 */
export function createApiClient(options: ApiClientOptions): ApiClient {
  const doFetch = options.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const now = options.now ?? Date.now;
  let blocked: ApiError | null = null;

  const base = async () => (await options.baseUrl()).replace(/\/+$/, "");
  const networkError = (error: unknown): ApiError => ({
    code: "network",
    message: error instanceof Error ? error.message : String(error),
  });

  return {
    get blocked() {
      if (blocked?.retryAt !== undefined && blocked.retryAt <= now()) blocked = null;
      return blocked;
    },

    async describe(request) {
      if (this.blocked) return { ok: false, error: this.blocked };
      const parsed = DescribeRequest.safeParse({
        ...request,
        installId: await options.installId(),
      });
      if (!parsed.success) {
        return {
          ok: false,
          error: { code: "invalid_request", message: parsed.error.message.slice(0, 500) },
        };
      }
      const started = now();
      let res: Response;
      try {
        res = await doFetch(`${await base()}/v1/describe`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(parsed.data),
        });
      } catch (error) {
        return { ok: false, error: networkError(error) };
      }
      const json: unknown = await res.json().catch(() => null);
      if (!res.ok) {
        const error = toApiError(res.status, json, res.headers.get("retry-after"), now());
        if (error.retryAt !== undefined) blocked = error;
        return { ok: false, error };
      }
      const response = DescribeResponse.safeParse(json);
      if (!response.success) {
        return { ok: false, error: { code: "upstream", message: "Malformed describe response" } };
      }
      return { ok: true, response: response.data, latencyMs: now() - started };
    },

    async track(videoId, mode) {
      let res: Response;
      try {
        const url = `${await base()}/v1/tracks/${encodeURIComponent(videoId)}?mode=${mode}`;
        res = await doFetch(url, { headers: { accept: "application/json" } });
      } catch (error) {
        return { ok: false, error: networkError(error) };
      }
      if (res.status === 404) return { ok: true, track: null };
      const json: unknown = await res.json().catch(() => null);
      if (!res.ok) {
        return {
          ok: false,
          error: toApiError(res.status, json, res.headers.get("retry-after"), now()),
        };
      }
      const track = Track.safeParse(json);
      if (!track.success) {
        return { ok: false, error: { code: "upstream", message: "Malformed track response" } };
      }
      return { ok: true, track: track.data };
    },

    async budget() {
      let res: Response;
      try {
        res = await doFetch(`${await base()}/v1/budget`, {
          headers: { accept: "application/json" },
        });
      } catch (error) {
        return { ok: false, error: networkError(error) };
      }
      const json: unknown = await res.json().catch(() => null);
      if (!res.ok) {
        return {
          ok: false,
          error: toApiError(res.status, json, res.headers.get("retry-after"), now()),
        };
      }
      const budget = BudgetStatus.safeParse(json);
      if (!budget.success) {
        return { ok: false, error: { code: "upstream", message: "Malformed budget response" } };
      }
      return { ok: true, budget: budget.data };
    },
  };
}
