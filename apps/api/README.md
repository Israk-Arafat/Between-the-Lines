# @btl/api

Cloudflare Worker (Hono) that turns keyframes and dialogue gaps into narration cues with Muse Ember
(`muse-ember-1.0`). `src/ember.ts` is the only module that calls Meta.

## Routes

| Route               | Purpose                                                 |
| ------------------- | ------------------------------------------------------- |
| `GET /health`       | `{ ok, model, promptVersion }`                          |
| `POST /v1/describe` | Keyframes + gaps → cues that fit each gap's word budget |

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

Pipeline: validate → Ember → `enforceWordBudgets` → if any cue is too long, **one** retry for just
those gaps at `maxWords − 2` → anything still over its real budget is dropped. `usage` and `costUsd`
are summed over both calls (a billed but failed retry is included).

Errors are `{ "error": { "code", "message", "issues"? } }`:

| Status | `code`                                 | When                                                              |
| ------ | -------------------------------------- | ----------------------------------------------------------------- |
| 400    | `invalid_json`, `invalid_request`      | Body is not JSON or fails `DescribeRequest`                       |
| 413    | `payload_too_large`                    | More than 8 frames, a frame over 120 KB, or > 1.4 MB body         |
| 502    | `upstream_truncated`, `upstream_error` | Ember hit `max_output_tokens`, errored or returned invalid output |
| 504    | `upstream_timeout`                     | No response from Ember within 20 s                                |

Every Ember call is reported to a `UsageRecorder` (`src/usage.ts`); it is a no-op until the D1
ledger lands.

## Configuration

| Name              | Kind                                                | Purpose                                                                         |
| ----------------- | --------------------------------------------------- | ------------------------------------------------------------------------------- |
| `MODEL_API_KEY`   | secret (`wrangler secret put`, `.dev.vars` locally) | Meta API key                                                                    |
| `ALLOWED_ORIGINS` | var in `wrangler.jsonc`                             | Comma-separated CORS patterns; `*` matches one host label, port or extension id |

## Local dev

```powershell
Copy-Item apps/api/.dev.vars.example apps/api/.dev.vars   # then set MODEL_API_KEY (gitignored)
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
```

Result on Tue Dec 1, 2026 (cold cache): two valid cues ("A bright beam rises above factories.",
"A giant robot towers over rooftops."), 2,162 input / 0 cached / 252 output tokens,
**$0.00034**, 2.4 s round trip through `wrangler dev`.

## Tests

`pnpm test` from the repo root runs `apps/api/test` with Vitest. Ember is faked: the client tests
inject `fetch` into the openai SDK, and the route tests inject an `EmberClient` through `createApp`.
