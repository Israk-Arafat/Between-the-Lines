export interface Env {
  /** Meta API key: `wrangler secret put MODEL_API_KEY`, or `.dev.vars` locally. */
  MODEL_API_KEY: string;
  /** Comma-separated CORS origin patterns; `*` matches one host label or port. */
  ALLOWED_ORIGINS?: string;
}
