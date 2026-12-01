# Between the Lines — Chrome extension

WXT + React 19 + Tailwind v4, Manifest V3. Live audio description on YouTube.

```sh
pnpm --filter @btl/extension dev      # WXT dev runner (opens Chrome with the extension)
pnpm --filter @btl/extension build    # .output/chrome-mv3, load it unpacked in chrome://extensions
WXT_BTL_DEBUG=true pnpm --filter @btl/extension build   # production build with the debug overlay
```

## Caption capture (T8)

YouTube's `/api/timedtext` URLs return an empty `200` unless they carry the player's `pot` token,
so the extension never fetches captions itself. It copies the player's own responses instead.

| Piece           | Where                                 | What it does                                                                                                                                                                                                       |
| --------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| MAIN-world hook | `entrypoints/youtube-main.content.ts` | Runs at `document_start`. Patches `fetch` and `XMLHttpRequest` to copy `/api/timedtext` and `/youtubei/v1/get_transcript` bodies (the page still gets the original response), and drives the player API on request |
| Bridge          | `lib/captions/bridge.ts`              | Namespaced, validated `window.postMessage` protocol between the two worlds                                                                                                                                         |
| Isolated script | `entrypoints/youtube.content/`        | Per-video state, SPA navigation, fallbacks, typed messaging, debug overlay                                                                                                                                         |
| Pure helpers    | `lib/captions/`                       | timedtext URL and body parsing (json3, vtt, srv3, srv1), track ranking, transcript parsing, `CaptionStore`                                                                                                         |

For each video (detected from the URL on load, `yt-navigate-finish` and WXT's location change):

1. **Passive:** wait until the main video (not an ad) is ready, then up to 2 s for a timedtext capture.
   The player often fetches a track on its own, for example when the user has captions on.
2. **Enable via the player API:** pick the best track from `getPlayerResponse().captions…captionTracks`
   (manual English, then ASR English, then manual, then ASR in any language), call `loadModule("captions")`
   and `setOption("captions", "track", …)`, hold for 3 s, then restore. If the user had captions off, the
   caption window is hidden throughout and YouTube's remembered caption preference is put back.
3. **Enable via the CC button:** the same, clicking the button. Needed on fresh page loads, where the
   API-triggered request can go out before the player has a `pot` token and comes back empty.
4. **Transcript panel:** click "Show transcript", use the captured `get_transcript` response or scroll
   the panel and read the rows (2026 `transcript-segment-view-model`, Polymer
   `ytd-transcript-segment-renderer` and the original `.cue-group` layouts), then close it. Rows only
   have start times, so each cue ends at its estimated speaking time (2 words/s + 0.5 s) or the next row.
5. Otherwise `source: "none"`, `status: "unavailable"`.

If several tracks are captured for a video, the best-ranked one wins. Captures are keyed by the `v`
URL parameter, so pre-roll ad captions and captions fetched before navigation finish land correctly.

### Messaging API for later tasks

Typed with `@webext-core/messaging` in `lib/messaging.ts`:

```ts
import { onMessage, sendMessage } from "@/lib/messaging";

// Side panel / background → the YouTube tab's content script
const state = await sendMessage("getCaptionState", undefined, tabId); // CaptionState | null

// Content script → extension pages, on every change (null when the tab leaves a video page)
onMessage("captionStateChanged", ({ data: state, sender }) => {
  /* … */
});
```

```ts
interface CaptionState {
  videoId: string;
  title: string;
  duration: number; // seconds, 0 until known
  cues: CaptionCue[]; // @btl/core
  gaps: Gap[]; // planGaps(cues, { duration })
  source: "timedtext" | "transcript-panel" | "none";
  status: "waiting" | "enabling-captions" | "reading-transcript" | "ready" | "unavailable";
  track?: { lang: string; asr: boolean; translatedTo?: string };
  updatedAt: number;
}
```

`captionStateChanged` is fire-and-forget; when no extension page is listening the error is ignored.
Inside the content script itself, use the `CaptionStore` instance directly.

### Debug overlay

Dev builds (or `WXT_BTL_DEBUG=true`) show a box in the bottom-left of YouTube with the source, track,
cue and gap counts and the first gaps, log `[BTL captions]` lines to the page console, and expose a
JSON summary in `#btl-caption-debug[data-btl-state]`.

### Verification (Dec 1, 2026)

Built with `WXT_BTL_DEBUG=true wxt build` and loaded unpacked into Playwright's Chromium (headed,
without the `--enable-automation` flag: with it, YouTube's BotGuard hands out tokens that make every
timedtext response empty). Read from the debug overlay and from `getCaptionState` sent by the
service worker.

| Video                                                                | Captions available        | Scenario                                  | Path used                                                                         | Track     | Cues | Gaps |
| -------------------------------------------------------------------- | ------------------------- | ----------------------------------------- | --------------------------------------------------------------------------------- | --------- | ---- | ---- |
| Wisecrack, _The Dark Knight Rises: What Went Wrong?_ (`Y8Wp3dafaMQ`) | manual en, ASR en, pt     | fresh profile, YouTube turned captions on | timedtext, passive                                                                | manual en | 266  | 9    |
| same                                                                 |                           | fresh profile, captions stayed off        | timedtext, API enable got an empty `pot`-less response, CC-button retry succeeded | manual en | 266  | 9    |
| _Charlie bit my finger – again!_ (`_OBlgSz8sSM`)                     | ASR en only               | user turned captions on                   | timedtext, passive (the pre-roll ad's track was ignored)                          | ASR en    | 5    | 3    |
| same                                                                 |                           | user turned captions off                  | timedtext, API enable                                                             | ASR en    | 5    | 3    |
| Ed Sheeran, _Perfect_ (`2Vv-BfVoq4g`)                                | manual en, ASR en, 4 more | user turned captions off                  | timedtext, API enable                                                             | manual en | 57   | 9    |
| related-video click from the above (SPA)                             | ASR en only               | captions off                              | timedtext, API enable; state reset per video                                      | ASR en    | 3    | 1    |
| _Me at the zoo_ (`jNQXAC9IVRw`)                                      | manual en, de             | every timedtext response forced empty     | transcript panel (DOM rows)                                                       | —         | 3    | 1    |

Whenever the user had captions off, they were off again afterwards (`isSubtitlesOn() === false`,
CC button not pressed), and no caption segment was visible while the extension held them on.

## Live description (T9a)

Produces description cues for the tab's current video and keeps them in state. Speaking them
(T9b), the side panel (T10) and smart pause (T11) build on this.

| Piece         | Where                                              | What it does                                                                                                                                                                           |
| ------------- | -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frame sampler | `entrypoints/youtube.content/sampler.ts`           | Every 500 ms while the main video plays (not paused, seeking, hidden or `#movie_player.ad-showing`): draws it to an `OffscreenCanvas` → core `toThumbnail` → `ChangeDetector`          |
| Keyframes     | `lib/describe/frames.ts`, `session.ts`             | On a change: 512 px JPEG at quality 0.7 (stepping to 0.55/0.4 to stay ≤ 120 KB) in a 24-frame ring buffer; cleared on seek and new video                                               |
| Fallback      | `entrypoints/background.ts` `captureFrame`         | If the canvas throws (tainted), `chrome.tabs.captureVisibleTab` cropped to the player rect, ≤ 2/s                                                                                      |
| Planner       | `lib/describe/plan.ts`                             | Mirrors `scripts/lib/plan.ts`: long silences split into ≤ 12 s `g<startMs>` pieces, ≤ 4 gaps and ≤ 4 frames per call, ±20/10 s caption context, last 5 cues carried forward            |
| Session       | `lib/describe/session.ts` (`DescriptionSession`)   | Pure state machine: track cache merge, what to request next, one request in flight, registry carry-forward, stale-response rejection, seek, backoff                                    |
| Describer     | `entrypoints/youtube.content/describer.ts`         | Wires captions + sampler + session to the background; broadcasts state                                                                                                                 |
| API client    | `lib/describe/api.ts`, `entrypoints/background.ts` | `POST /v1/describe`, `GET /v1/tracks/:videoId?mode=` from the service worker with a persistent random `installId`; maps errors to typed codes and refuses calls locally during backoff |

Per video:

1. **Track cache first.** `GET /v1/tracks/:videoId?mode=` for the current mode (the API applies its
   pipeline version). `complete` → load the cues, never call describe ($0). `partial` → load the
   cues; a gap counts as done if a cached cue has its id **or overlaps it in time** (another viewer
   may have had a different caption track). Unreachable cache → describe live.
2. **Schedule.** Each tick, the next open gap (not done, not pending, ≥ 1.5 s left, budget > 0)
   that starts within `4 s × playbackRate` of `currentTime` fires a call together with open gaps
   starting ≤ 6 s after it (≤ 4). Frames are `selectKeyframesForGap(…, { since, max: 4 })` where
   `since` is the last described point; no new keyframes → no call (nothing changed on screen).
3. **Seek** clears keyframes and `since` and resets the detector; done gaps are never re-described,
   in-flight responses are still applied. Each response carries a ticket (`videoId` + session epoch);
   responses for another video or an earlier mode are ignored.
4. **Errors.** 402 `budget_exhausted`, 429 `install_quota` / `rate_limited` → typed status, the
   gaps are released and calls are refused (in the background too) until `Retry-After` (10 min for
   402). 5xx/network → one retry per gap, then it is skipped. Gaps the model leaves empty are done.

### Settings (`lib/settings.ts`, `wxt/storage`)

| Key            | Default                                                       | Notes                                                                    |
| -------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `installId`    | random 22-char base64url, created on first use                | Sent as `installId`; per-install quota and rate limit                    |
| `apiBaseUrl`   | `WXT_BTL_API_URL` at build time, else the deployed worker URL | Dev: `chrome.storage.local.set({ apiBaseUrl: "http://localhost:8787" })` |
| `describeMode` | `essential`                                                   | Changing it restarts the video's session in the new mode                 |

Permissions: host access to YouTube and the API (deployed, `localhost:8787`, `127.0.0.1:8787`).
`captureVisibleTab` needs `activeTab` (granted by clicking the toolbar icon) or `<all_urls>`, which
is an optional permission T10 can request; a YouTube host permission is not enough.

### Messaging API for T9b / T10

```ts
import { onMessage, sendMessage } from "@/lib/messaging";

const state = await sendMessage("getDescriptionState", undefined, tabId); // DescriptionState | null
onMessage("descriptionStateChanged", ({ data: state }) => {}); // on every change; null off video pages
onMessage("describeResult", ({ data }) => {}); // once per successful call: sum data.costUsd for the meter
const backoff = await sendMessage("getApiStatus", undefined); // ApiError | null (answered by background)
```

```ts
interface DescriptionState {
  videoId: string;
  mode: DescribeMode;
  cues: DescriptionCue[]; // DescribeCue { gapId, start, end, text, priority } + source: "cache" | "live"; sorted, one per gap
  pending: string[]; // gap ids with a request in flight
  status:
    | "idle"
    | "checking-cache"
    | "waiting-captions"
    | "no-captions"
    | "live"
    | "complete"
    | "rate-limited"
    | "quota-exceeded"
    | "budget-exhausted"
    | "error";
  cache: "unknown" | "none" | "partial" | "complete";
  spentUsd: number; // live describe spend in this tab since page load (all videos)
  calls: number; // describe calls for this video
  lastLatencyMs?: number;
  lastError?: ApiError; // { code: "budget_exhausted" | "install_quota" | "rate_limited" | "invalid_request" | "upstream" | "network" | "unknown", serverCode?, httpStatus?, message, retryAt? }
  updatedAt: number;
}
interface DescribeResultEvent {
  videoId: string;
  gapIds: string[];
  cueCount: number;
  costUsd: number;
  usage: Usage;
  latencyMs: number; // request → cues ready
  leadSeconds: number; // media seconds from cues ready to the first gap's start (negative = late)
}
```

Inside the content script, `startDescriber(…).session` is the `DescriptionSession` itself.
Debug builds add a purple box above the caption box (`#btl-describe-debug[data-btl-state]`) and log
`[BTL describe]` lines. Setting `document.documentElement.dataset.btlFrameSource = "capture"` from the
page console forces the screenshot fallback.

### Verification (Dec 1, 2026)

Debug build loaded unpacked into Playwright's Chromium, **headed** and without `--enable-automation`.
Headless Chromium plays YouTube for only about 40 s before the player shows "Something went wrong";
that happens with no extension loaded too. Video: Blender's _Tears of Steel_ (CC BY) on YouTube
(`R6MlUcmOul8`, manual English captions captured by timedtext: 76 cues, 38 gaps), mode `essential`,
deployed API.

| Run                                                     | What happened                                                                                                                                                                                                                                     |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Play 0:00–2:00, seek to 5:00, play 30 s (fresh install) | Cache `partial` (2 cues from an earlier headless try) merged; those gaps were skipped. 9 calls, 8 cues, 0 over budget (e.g. 17/25, 21/25, 4/4 words). After the seek, the next call carried only post-seek keyframes and earlier gaps stayed done |
| Fresh page and install, play 0:00–2:15                  | Cache `partial` loaded **10 cues**; none of their gaps were requested again. Only 3 calls, for gaps without a cached cue                                                                                                                          |
| Forced `captureVisibleTab` fallback, API unreachable    | Without `activeTab`/`<all_urls>`: refused, as documented. With `<all_urls>` patched into the built manifest: 11 keyframes in 25 s (canvas path: 13)                                                                                               |
| Dead API URL                                            | `network` errors, one retry per gap, status `error`, $0                                                                                                                                                                                           |

Canvas capture of YouTube's `<video>` was never tainted: 59 keyframes in 2 minutes at 512 px.

**Lead time** (request fired 3.5–4.0 s ahead of the gap, at 1×):

| Measure                           | Value                                                                                                                              |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Request → cues ready (14 calls)   | median **1.97 s**, p90 2.85 s, max 3.72 s, min 1.32 s                                                                              |
| Cues ready before the gap started | **10/10** scheduled calls, by 0.01–2.35 s (median 1.86 s)                                                                          |
| Late                              | Only the first gaps of a page load (0:00, 0:11), which began before captions were captured: 2.4–4.9 s late, still inside 11 s gaps |
| Cost                              | $0.00009–$0.00033 per call; **$0.0031 total** for all T9a runs (global ledger $0.029123 → $0.032214)                               |
