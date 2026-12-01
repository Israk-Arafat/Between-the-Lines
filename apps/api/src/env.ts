export interface Env {
  /** Meta API key: `wrangler secret put MODEL_API_KEY`, or `.dev.vars` locally. */
  MODEL_API_KEY: string;
  /** Comma-separated CORS origin patterns; `*` matches one host label or port. */
  ALLOWED_ORIGINS?: string;
  /** Budget ledger and track cache. */
  DB: D1Database;
  /** 30 describe calls per minute per install. Absent in some local setups, then not enforced. */
  DESCRIBE_LIMITER?: RateLimit;
}
