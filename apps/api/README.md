# @btl/api

Cloudflare Worker (Hono) that turns keyframes and dialogue gaps into narration cues with Muse Ember
(`muse-ember-1.0`), guards the project's $10 budget and caches finished description tracks in D1.
`src/ember.ts` is the only module that calls Meta.

## Routes

| Route                                     | Purpose                                                     |
| ----------------------------------------- | ----------------------------------------------------------- |
| `GET /health`                             | `{ ok, model, promptVersion }`                              |
| `POST /v1/describe`                       | Keyframes + gaps → cues that fit each gap's word budget     |
| `GET /v1/tracks/:videoId?mode=`           | The cached track as JSON, or WebVTT; 404 if none            |
| `POST /v1/tracks/:videoId/complete?mode=` | Freezes a track as `complete` (no more appends); idempotent |
| `GET /v1/budget`                          | `BudgetStatus` for the cost meter and website counter       |

### `POST /v1/describe`

Body is `DescribeRequest` and the response is `DescribeResponse`, both from `@btl/core`
(`packages/core/src/schemas.ts`):

```jsonc
// request: 1–12 gaps, 1–8 JPEG data-URL frames (≤ 120 KB each), body ≤ 1.4 MB
{ "videoId", "title", "mode": "essential|cinematic|learning", "registry": [{ "key", "value" }],
  "recentCues": [], "captions": "", "gaps": [{ "id": "g1000", "start", "end", "maxWords" }],
  "frames": [{ "time", "image": "data:image/jpeg;base64,…" }], "installId" }
// 200
{ "cues": [{ "gapId", "start", "end", "text", "priority" }], "registry": [/* updates to merge */],
  "pause": { "needed", "afterFrame", "text" },
  "usage": { "inputTokens", "cachedTokens", "outputTokens" }, "costUsd" }
```

Pipeline: validate → rate limit → reserve budget → Ember → settle budget → `enforceWordBudgets` →
if any cue is too long, **one** retry for just those gaps at `maxWords − 2` (it reserves and settles
its own budget, and is skipped if the budget is gone) → anything still over its real budget is
dropped → cues are appended to the track cache. `usage` and `costUsd` are summed over both calls (a
billed but failed retry is included).

Errors are `{ "error": { "code", "message", "issues"? } }`:

| Status | `code`                                 | When                                                               |
| ------ | -------------------------------------- | ------------------------------------------------------------------ |
| 400    | `invalid_json`, `invalid_request`      | Body is not JSON or fails `DescribeRequest`                        |
| 402    | `budget_exhausted`                     | The global $9.00 cap is reached                                    |
| 413    | `payload_too_large`                    | More than 8 frames, a frame over 120 KB, or > 1.4 MB body          |
| 429    | `rate_limited`                         | Over 30 calls/min for this `installId` (`Retry-After: 60`)         |
| 429    | `install_quota`                        | This `installId` spent $0.05 today, UTC (`Retry-After` = midnight) |
| 502    | `upstream_truncated`, `upstream_error` | Ember hit `max_output_tokens`, errored or returned invalid output  |
| 504    | `upstream_timeout`                     | No response from Ember within 20 s                                 |

### Budget guard (`src/budget.ts`)

Before each Ember call the worker reserves a worst-case estimate (every input token uncached at
3,000 prefix + 1,600 per frame + request text, plus the full 700 output tokens; ≈ $0.0011 for a
2-frame call that really costs ≈ $0.0004) with one atomic statement each:

```sql
UPDATE budget SET spent_usd = spent_usd + :est WHERE id = 1 AND spent_usd + :est <= cap_usd;
INSERT INTO installs … ON CONFLICT DO UPDATE SET spent_usd = spent_usd + :est
  WHERE spent_usd + :est <= 0.05;
```

Zero rows changed means 402 or 429 (an install refusal refunds the global reservation). After the
call, `spent_usd` is settled to what Meta billed: the actual cost for successes and billed
failures, **0** for upstream errors and timeouts (full refund). Every call, ok or not, is written to
the `ledger`. `budget.spent_usd` therefore equals the ledger total plus calls still in flight.

### Track cache (`src/tracks.ts`)

Each successful describe merges its cues (id = gap id) into the `partial` track for
`(videoId, pipelineVersion, mode)` in one upsert, so concurrent viewers never drop each other's
cues; a re-described gap replaces the old cue. `pipelineVersion` is core's `PROMPT_VERSION`, so a
new prompt starts fresh tracks. `GET /v1/tracks/:videoId?mode=essential` returns core's `Track`
(cues sorted by time, `costUsd`, `status`, `updatedAt`, and the same cues as `vtt`). Send
`Accept: text/vtt` or `?format=vtt` for a bare `text/vtt` file for `<track kind="descriptions">`.
Complete tracks are cached for 5 minutes and never change again.

### `GET /v1/budget`

`{ spentUsd, capUsd, calls, avgCostPerMin, minutesDescribed }`: `calls` counts ledger rows,
`minutesDescribed` sums each track's last cue end, and `avgCostPerMin` is the ledger's total cost
divided by those minutes.

## Database (D1 + Drizzle)

Schema: `src/db/schema.ts` (`budget`, `ledger`, `tracks`, `installs`). Migrations in `migrations/`
are generated by drizzle-kit and applied by wrangler; `0001_seed_budget.sql` seeds the single
budget row with the $9.00 cap. To change the cap:
`wrangler d1 execute between-the-lines --remote --command "UPDATE budget SET cap_usd = 9 WHERE id = 1"`.

```powershell
pnpm --filter @btl/api db:generate        # after editing schema.ts
pnpm --filter @btl/api db:migrate:local   # .wrangler/state (gitignored)
pnpm --filter @btl/api db:migrate:remote
```

## Deployment

**Live:** https://between-the-lines-api.nhnihal100200.workers.dev (deployed Tue Dec 1, 2026; remote
D1 `between-the-lines`, `0d50f43e-6e2e-4273-88d4-269a7d9fbaef`).

```powershell
cd apps/api
npx wrangler login                                    # once
pnpm db:migrate:remote                                # before deploying a schema change
pnpm run deploy
# MODEL_API_KEY from the repo-root .env, without echoing it (wrangler trims the newline):
((Select-String ..\..\.env -Pattern '^MODEL_API_KEY=').Line -replace '^MODEL_API_KEY=','') | npx wrangler secret put MODEL_API_KEY
```

Smoke test (free): `/health` → `{ ok: true, … }`, `/v1/budget` → `$9` cap, `/v1/tracks/x` → 404.
`ALLOWED_ORIGINS` in `wrangler.jsonc` includes the web demo on Pages
(`https://between-the-lines-app.pages.dev` and its preview subdomains) and the first, superseded
deploy (`https://between-the-lines-ehy.pages.dev`), which still runs.

## Configuration

| Name               | Kind                                                | Purpose                                                                         |
| ------------------ | --------------------------------------------------- | ------------------------------------------------------------------------------- |
| `MODEL_API_KEY`    | secret (`wrangler secret put`, `.dev.vars` locally) | Meta API key                                                                    |
| `ALLOWED_ORIGINS`  | var in `wrangler.jsonc`                             | Comma-separated CORS patterns; `*` matches one host label, port or extension id |
| `DB`               | D1 binding                                          | Budget, ledger, tracks, installs                                                |
| `DESCRIBE_LIMITER` | Rate Limiting binding                               | 30 describe calls / 60 s per `installId`; fails open if missing                 |

## Local dev

```powershell
Copy-Item apps/api/.dev.vars.example apps/api/.dev.vars   # then set MODEL_API_KEY (gitignored)
pnpm --filter @btl/api db:migrate:local
pnpm --filter @btl/api dev                                 # http://127.0.0.1:8787
```

### Live smoke test (one paid call, ≈ $0.0004)

Needs two JPEGs about 512 px wide and under 120 KB each, e.g. CC BY _Tears of Steel_ stills
(© Blender Foundation, mango.blender.org) resized like `scripts/spike.ts` does.

```powershell
$frame = { param($path, $time) @{ time = $time; image = "data:image/jpeg;base64," + [Convert]::ToBase64String([IO.File]::ReadAllBytes($path)) } }
$body = @{
  videoId = "tears-of-steel"; title = "Tears of Steel"; mode = "essential"
  registry = @(); recentCues = @(); captions = "You're the only one who can stop it."
  gaps = @(@{ id = "g1000"; start = 1; end = 4; maxWords = 6 }, @{ id = "g8000"; start = 8; end = 11; maxWords = 6 })
  frames = @((& $frame "frame0.jpg" 0.5), (& $frame "frame1.jpg" 7.5))
  installId = "smoke-test-01"
} | ConvertTo-Json -Depth 5
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8787/v1/describe -ContentType "application/json" -Body $body | ConvertTo-Json -Depth 5
Invoke-RestMethod http://127.0.0.1:8787/v1/budget
(Invoke-WebRequest "http://127.0.0.1:8787/v1/tracks/tears-of-steel?format=vtt").Content
```

Results on Tue Dec 1, 2026 through `wrangler dev` with local D1, same body sent twice 10 s apart:

| Call | Input | Cached | Output (reasoning) | Cost      | Latency |
| ---- | ----- | ------ | ------------------ | --------- | ------- |
| 1    | 2,106 | 0      | 351 (231)          | $0.000386 | 2.4 s   |
| 2    | 2,106 | 2,036  | 298 (156)          | $0.000164 | 2.6 s   |

Both calls wrote ledger rows; `budget.spent_usd` and the install's row settled to exactly
$0.000550 (the ledger total); the track held the second call's cues and served them as WebVTT.

## Tests

`pnpm test` from the repo root runs `apps/api/test` with Vitest. Ember is faked: the client tests
inject `fetch` into the openai SDK, and the route tests inject an `EmberClient` through
`createApp`. D1 is real: `test/d1.ts` starts Miniflare (workerd's SQLite) per test file and
re-applies `migrations/` before each test, so the budget SQL, upserts and JSON queries run exactly
as in production.
