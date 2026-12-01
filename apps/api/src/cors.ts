import { cors } from "hono/cors";
import type { Env } from "./env.ts";

/** The extension and local dev servers; production web origins are added via `ALLOWED_ORIGINS`. */
export const DEFAULT_ALLOWED_ORIGINS = "chrome-extension://*,http://localhost:*,http://127.0.0.1:*";

/** Turns `a,b*` patterns into one matcher; `*` matches a single host label, port or extension id. */
export function originMatcher(patterns: string): (origin: string) => boolean {
  const regexes = patterns
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const source = p
        .split("*")
        .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
        .join("[A-Za-z0-9-]+");
      return new RegExp(`^${source}$`);
    });
  return (origin) => regexes.some((re) => re.test(origin));
}

const matchers = new Map<string, (origin: string) => boolean>();

function matcherFor(env: Env | undefined) {
  const patterns = env?.ALLOWED_ORIGINS ?? DEFAULT_ALLOWED_ORIGINS;
  let match = matchers.get(patterns);
  if (!match) {
    match = originMatcher(patterns);
    matchers.set(patterns, match);
  }
  return match;
}

export const corsMiddleware = cors({
  origin: (origin, c) => (origin && matcherFor(c.env as Env | undefined)(origin) ? origin : null),
  allowMethods: ["GET", "POST", "OPTIONS"],
  allowHeaders: ["Content-Type"],
  maxAge: 86_400,
});
