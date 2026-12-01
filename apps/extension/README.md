# Between the Lines — Chrome extension

WXT + React 19 + Tailwind v4, Manifest V3. Live audio description on YouTube.

## Install (for judges)

1. Download `between-the-lines-extension-<version>.zip` from the
   [GitHub Releases](https://github.com/Israk-Arafat/Between-the-Lines/releases) page (or build it:
   `pnpm install && pnpm extension:release`, which writes it to `release/`) and unzip it into a folder.
2. Open `chrome://extensions` in Chrome (or Edge: `edge://extensions`).
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and choose the unzipped folder (the one containing `manifest.json`).
5. Pin _Between the Lines_ from the puzzle-piece menu, open a YouTube video with captions (try
   [_Tears of Steel_](https://www.youtube.com/watch?v=R6MlUcmOul8)) and click the toolbar icon to open
   the side panel. YouTube tabs that were already open before installing need a reload.

Descriptions are spoken in Chrome's built-in voice by default; switch to **My screen reader** in the
panel to have NVDA, JAWS or VoiceOver read them instead. **Alt+Shift+D** turns descriptions on or off
and **Alt+Shift+L** repeats the last one (change them at `chrome://extensions/shortcuts`).

```sh
pnpm --filter @btl/extension dev      # WXT dev runner (opens Chrome with the extension)
pnpm --filter @btl/extension build    # .output/chrome-mv3, load it unpacked in chrome://extensions
pnpm extension:zip                    # production build zipped: .output/between-the-lines-<version>-chrome.zip
pnpm extension:release                # the same, checked and copied to release/between-the-lines-extension-<version>.zip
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

Permissions: host access to YouTube and the deployed API; dev and debug builds (and builds with a
local `WXT_BTL_API_URL`) also get `localhost:8787` and `127.0.0.1:8787`, release builds don't.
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
  videoSpentUsd: number; // live describe spend for this video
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

## Narration (T9b)

Speaks each description cue when its gap starts, ducks the video meanwhile and logs what happened.

| Piece        | Where                                     | What it does                                                                                                                                                           |
| ------------ | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Planner      | `lib/narrate/timing.ts`                   | Pure: when to speak, late-cue fit, seek/rewind, `helpful` skip above 1.5×                                                                                              |
| Ducker       | `lib/narrate/ducker.ts`                   | Pure: `volume × duckLevel` while speaking, restores the exact previous volume, keeps a volume the user set mid-cue, restores itself after a safety timeout             |
| Narrator     | `lib/narrate/narrator.ts`                 | Pure: one utterance at a time, stale-event guard, watchdog, cut at dialogue, voice calibration, narration log and counts                                               |
| Content side | `entrypoints/youtube.content/narrator.ts` | Ticks from `timeupdate`, a 100 ms interval and a precise timer before each cue start/cut; speech ports; live region; cancels on pause, seek, video change, ad, disable |
| Speech       | `entrypoints/background.ts`               | `chrome.tts.speak(…, { enqueue: false })`; forwards `start` / `end` (with measured duration) / `interrupted` / `error` to the tab as `speechEvent`                     |

Rules:

1. **Speak** a cue when playback reaches its gap if its estimated speech fits before dialogue resumes
   (`gap end + 0.2 s padding − now`, in wall seconds at the current playback rate). The estimate is the
   longer of the gap budget's rule (2.5 words/s × rate) and characters at 15/s plus pauses for
   sentences (0.5 s), colons (1 s, e.g. "Text:") and commas (0.25 s), times a **voice calibration**
   factor in [1, 2] learnt from measured TTS durations (fast up, slow down). On Windows' default voice
   cues with on-screen text ran up to 57 % longer than the plain word rule, and one overran.
2. **Late cues** (arrived after their gap started) are spoken only if the rest of the gap fits;
   otherwise `skipped-late`. A live cue whose gap already ended is also `skipped-late`; old cached cues
   and cues passed by a seek are dropped silently.
3. **One utterance at a time.** A cue due while something is spoken waits; if it no longer fits when
   the speech ends it is `skipped-overlap`. In-gap TTS still running 0.1 s before dialogue resumes is
   **cut** (`interrupted`, reason `dialogue`) rather than talk over it.
4. **Cancel** (`interrupted`) on pause, seek, video change, ad start, descriptions off, output change.
   Each cue is spoken once; seeking back before it makes it due again. Above 1.5× playback, `helpful`
   cues are `skipped-rate`.
5. **Screen-reader output** writes the cue into a visually hidden `#btl-live-region`
   (`aria-live="polite"`, `aria-atomic="true"`), cleared first so repeats are announced again. The
   video is ducked for the estimated speaking time; these entries have no measured duration.
6. **Turning descriptions off** also stops live describe calls (no spending).

### Settings (`local:narration`, one object)

| Field        | Default       | Notes                                                                             |
| ------------ | ------------- | --------------------------------------------------------------------------------- |
| `enabled`    | `true`        | Alt+Shift+D toggles it and announces "Audio descriptions on/off"                  |
| `output`     | `"tts"`       | `"tts"` or `"screen-reader"`                                                      |
| `voiceName`  | `""`          | A `chrome.tts` voice name (`getVoices`); empty or unknown → default voice         |
| `rate`       | `1`           | Clamped to 1.0–1.4                                                                |
| `ducking`    | `true`        |                                                                                   |
| `duckLevel`  | `0.35`        | Volume multiplier while speaking, 0–1                                             |
| `smartPause` | `"essential"` | `"off"`, `"essential"` or `"learning"`; see [Smart pause (T11)](#smart-pause-t11) |

```ts
import { getNarrationSettings, narrationItem, updateNarrationSettings } from "@/lib/settings";
await updateNarrationSettings({ rate: 1.2 }); // merges, clamps and saves; the tab reacts via watch
```

### Shortcuts (`commands`)

| Command               | Default     |                                                                                           |
| --------------------- | ----------- | ----------------------------------------------------------------------------------------- |
| `toggle-descriptions` | Alt+Shift+D | Off: stops speech now, no new speech or describe calls                                    |
| `repeat-description`  | Alt+Shift+L | Speaks the last cue immediately (even mid-dialogue), ducked; "No description yet" if none |

Chrome 158 reserves **Alt+Shift+R** (and Alt+Shift+P): with it in the manifest, `commands.getAll()`
reports the command with an empty shortcut. Show the real keys from `chrome.commands.getAll()` in the
UI, since users can rebind them at `chrome://extensions/shortcuts`. Debug builds expose the handler in
the service worker as `btlCommand("repeat-description", tab)`.

### Messaging API for T10 / the benchmark

```ts
const state = await sendMessage("getNarrationState", undefined, tabId); // NarrationState | null
onMessage("narrationStateChanged", ({ data: state }) => {}); // on every change; null off video pages
const voices = await sendMessage("getVoices", undefined); // { voiceName, lang?, remote? }[]
```

```ts
interface NarrationState {
  videoId: string;
  enabled: boolean;
  output: "tts" | "screen-reader";
  speaking: { gapId: string; text: string; repeat: boolean; pause?: boolean } | null; // pause: a smart pause
  ducked: boolean;
  speechFactor: number; // voice calibration in use
  lastCue: { gapId: string; text: string } | null;
  counts: {
    spoken;
    skippedLate;
    skippedOverlap;
    skippedRate;
    interrupted;
    cutAtDialogue;
    repeats;
    pauses; // smart pauses (T11)
    measured;
    talkOver;
  };
  log: NarrationLogEntry[]; // this video, oldest first, ≤ 1000
  updatedAt: number;
}
interface NarrationLogEntry {
  gapId: string;
  text: string;
  priority;
  source?: "cache" | "live";
  outcome:
    | "spoken"
    | "skipped-late"
    | "skipped-overlap"
    | "skipped-rate"
    | "interrupted"
    | "paused-description"; // T11: gapId p<ms>, gapStart = gapEnd = where the video was paused
  repeat?: boolean; // Alt+Shift+L; excluded from counts other than `repeats`
  output: "tts" | "screen-reader";
  at: number; // epoch ms
  mediaTime: number;
  gapStart: number;
  gapEnd: number;
  gapSeconds: number;
  playbackRate: number;
  rate: number;
  estimatedSeconds: number;
  speechFactor: number;
  availableSeconds?: number; // wall s from speech start until dialogue resumes
  durationSeconds?: number; // measured TTS start → end (or interruption)
  endMediaTime?: number;
  overrunSeconds?: number; // endMediaTime − gapEnd
  talkOver?: boolean; // TTS (spoken or cut) with overrunSeconds > 0.2 (the gap's padding)
  pauseSeconds?: number; // smart pause: wall s the video was held (pause → resume or cancellation)
  resumed?: boolean; // smart pause: playback was resumed automatically
  reason?:
    | "pause"
    | "seek"
    | "video-change"
    | "ad"
    | "disabled"
    | "replaced"
    | "output-change"
    | "timeout"
    | "error"
    | "dialogue"
    | "interaction"; // smart pause: the viewer pressed play, a key or the mouse
  error?: string;
}
```

Talk-over rate = `counts.talkOver / counts.measured`. Debug builds add a green box in the bottom-right
(`#btl-narrate-debug[data-btl-state]`, the full `NarrationState`) and log `[BTL narrate]` lines.

### Verification (Dec 1, 2026)

Debug build in headed Playwright Chromium 158 (as T9a), _Tears of Steel_ (`R6MlUcmOul8`), Windows'
default `chrome.tts` voice, rate 1, volume set to 0.8 through YouTube's player. Final run: play
0:00–2:05 (volume changed to 0.5 through the player mid-cue at 1:03), seek back to 0:00 and play 15 s,
pause, repeat, toggle off, play 20 s, toggle on, play 25 s.

| Measure                 | Result                                                                                                                                           |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| In-gap cues             | **10 spoken**, 2 `skipped-late` (the same 11-word "Text: 40 YEARS LATER…" cue in a 6.3 s gap, twice), 0 overlap, 0 cut                           |
| Talk-over               | **0 / 10** measured; every spoken cue ended 2.1–7.7 s before its gap's end                                                                       |
| Speech time vs estimate | 3.5–8.4 s spoken against 3.3–8.8 s estimated; calibration settled at 1.02–1.08                                                                   |
| Start time              | 0.01–0.02 s after the gap start (two at 0.2–0.25 s: right after page load, and one slow tick)                                                    |
| Ducking                 | 0.8 → 0.28 while speaking → **exactly 0.8** after; after the user's mid-cue change to 0.5, it stayed 0.5 and later cues ducked 0.5 → 0.175 → 0.5 |
| Seek back               | Cues after the seek target spoken again                                                                                                          |
| Repeat (handler path)   | Spoken immediately with the video paused, 0.8 → 0.28 → 0.8                                                                                       |
| Descriptions off        | 0 log entries and 0 describe calls in 20 s of playback; back on → narration resumed                                                              |
| Screen-reader output    | Cues written to the 1 px `aria-live="polite"` region at the gap start, video ducked, no TTS                                                      |
| Spend                   | All cues but one from the track cache; **$0.00033** total for T9b runs (ledger $0.032214 → $0.032548)                                            |

Earlier runs, before the fixes: with the plain word estimate, "Text: 40 YEARS LATER. A ruined, dark
interior with glowing portals." (estimated 4.4 s) took 6.7 s and **overran by 0.43 s** (1 talk-over in
9); with only the dialogue cut added, that cue was cut and calibration chasing punctuation reached
1.41 and skipped two cues that fit. Key presses from Playwright (CDP) and other synthetic input do not
reach extension commands, so the shortcuts were checked as registered with `commands.getAll()` and
the handler was driven through `btlCommand`.

## Side panel (T10)

Opened from the toolbar icon (`sidePanel.setPanelBehavior({ openPanelOnActionClick: true })`); it follows
the active tab of its window.

| Piece          | Where                                        | What it does                                                                                                                                       |
| -------------- | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| View helpers   | `lib/panel/view.ts`                          | Pure: status badge from caption/description state, cue list (descriptions + dialogue + pending gaps) with narration outcomes, cost, talk-over, VTT |
| Store          | `lib/panel/store.ts`                         | Zustand (vanilla) store: per-tab state, optimistic settings, announcements; side effects behind a `PanelApi`                                       |
| Wiring         | `entrypoints/sidepanel/connect.ts`           | Tab tracking, state pushes, polls (playback 400 ms, frame/API status 3 s, `/v1/budget` 30 s), storage watches, voices, `commands.getAll()`         |
| UI             | `entrypoints/sidepanel/components/`          | React 19 + Tailwind v4 with shadcn-style primitives in `components/ui/` (cva + `cn`), the web demo's slate/amber palette                           |
| Content script | `entrypoints/youtube.content/index.ts`, etc. | Answers `getPlayback`, `seekTo` and `getFrameStatus` for the panel                                                                                 |

What it shows:

- **Header:** video title, the on/off switch (same setting as Alt+Shift+D) and a status badge: _Loading
  captions_, _Checking shared track_, _Describing_, _Cached track_, _No captions found_, _Rate limited_,
  _Daily limit reached_, _Budget exhausted_, _Error_, _Off_, _Reload the page_ (tab open before install)
  or _No video_, with a sentence of detail.
- **Cues:** descriptions interleaved with dialogue (dialogue can be hidden), each description marked
  _Speaking now_, _Spoken_, _Skipped: arrived late_ / _overlapped_ / _playback too fast_, _Interrupted_ or
  _Upcoming_ and _cached_ when it came from the shared track; gaps being described show _Writing a
  description…_. The cue playing now is highlighted and kept in view; choosing a cue seeks the video.
- **Narration:** spoken and skipped counts and talk-over (`counts.talkOver / counts.measured`).
- **Cost:** this video's spend (`videoSpentUsd`, or the sum of `describeResult.costUsd` if larger),
  Ember calls, cached vs live cues, last call cost and median lead time; "Loaded from the shared cache:
  $0" for a complete cached track. Below it the project-wide `/v1/budget` (fetched by the background):
  spent of $10 with the API's hard cap marked, cost per minute, minutes described and total calls.
- **Settings:** built-in voice or my screen reader, voice (`getVoices`), rate 1.0–1.4, ducking and its
  level, description style (essential / cinematic / learning; a change restarts the video's session),
  smart pause (off / essential / learning, T11),
  the real shortcuts from `chrome.commands.getAll()` (or "Not set") and a button that opens
  `chrome://extensions/shortcuts`.
- **Export:** downloads the current description cues as `<videoId>.<mode>.descriptions.vtt` (core
  `toWebVtt`).
- **Screenshot permission:** only when canvas capture failed _and_ `captureVisibleTab` was refused, an
  "Allow screenshot capture" button requests the optional `<all_urls>` host permission.

Accessibility: landmarks (`header`, `main`), one `h1` and an `h2` per card, every control labelled
(native radios, selects and range inputs; switches are `role="switch"` buttons with `<label for>`), a
visible amber focus ring, `motion-safe` animations and auto-scroll that respects reduced motion and never
moves focus. The cue list is one tab stop (roving tabindex on the current cue; arrows, Page Up/Down,
Home and End move inside it), so keyboard users reach the settings in a few presses. A polite
`role="status"` region announces status changes and action results (download, permission, failed seek),
not individual cues: in screen-reader mode cues are read from the page's own live region.

Additions to the messaging API:

```ts
const playback = await sendMessage("getPlayback", undefined, tabId); // { videoId, time, duration, paused, playbackRate, ad } | null
await sendMessage("seekTo", { time: 42 }, tabId); // false if there is no video (or an ad is showing)
const frame = await sendMessage("getFrameStatus", undefined, tabId); // { source: "canvas" | "capture", captureError }
const budget = await sendMessage("getBudget", undefined); // { ok: true, budget: BudgetStatus } | { ok: false, error: ApiError }
```

`sidepanel.html?tabId=<id>` pins the panel to one tab instead of the active one, for a detached panel
window or automated checks.

### Verification (Dec 1, 2026)

Unit and component tests: `lib/panel` logic, plus Testing Library tests of the panel (status, cue states,
seeking, roving focus, settings, export, announcements, permission button) and axe-core on three panel
states (playing, no video, capture blocked) in happy-dom.

Live: debug build in headed Playwright Chromium 158 (as T9a/T9b), _Tears of Steel_ (`R6MlUcmOul8`), the
panel page opened at 400 px in a popup window pinned to the YouTube tab with `?tabId=` (Playwright can't
click the toolbar icon). Played 0:00–0:45, then seeked ahead of an uncached gap (2:18) for one live call.

| Check                     | Result                                                                                                                       |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Status                    | _Describing_ (shared track `partial`), detail "Using the shared track and describing the gaps it is missing…"                |
| Live cues                 | 14 descriptions (13 cached, 1 live) interleaved with 76 dialogue lines; highlight moved through 18 cues; _Speaking now_ live |
| Narration states          | _Spoken_, _Skipped: arrived late_, _Speaking now_ matched the narration log; talk-over 0/3                                   |
| Cost meter                | $0 until the live call, then **$0.00019** and 1 Ember call (state `videoSpentUsd` 0.000189); project budget "$0.033 of $10"  |
| Seek                      | Enter on the 0:11 cue moved the video to 11.5 s                                                                              |
| Keyboard                  | Tab: switch → dialogue toggle → current cue → output → voice → rate → ducking → level → style, all with a visible ring       |
| Screen-reader output      | Saved to `local:narration`, reached the tab; the next cue was written to `#btl-live-region` instead of spoken by TTS         |
| On/off switch             | Narration `enabled` false and badge _Off_, then back on                                                                      |
| Export                    | `R6MlUcmOul8.essential.descriptions.vtt`, 14 cues                                                                            |
| axe (Chromium)            | 0 violations for WCAG 2.2 AA + best practice, colour contrast included                                                       |
| Shortcuts                 | Alt+Shift+D and Alt+Shift+L read from `commands.getAll()`                                                                    |
| Forced screenshot capture | With no `activeTab`, the "Allow screenshot capture" button appeared; it is absent while canvas capture works                 |
| Spend                     | **$0.000189** in total (ledger $0.032548 → $0.032737)                                                                        |

## Smart pause (T11)

Talk-heavy videos (lectures, tutorials, cooking) have almost no dialogue gaps, so a new slide, a code
change or a key step would go undescribed. Smart pause stops the video briefly to describe it.

| Piece        | Where                                        | What it does                                                                                                                                         |
| ------------ | -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Trigger      | `lib/narrate/smart-pause.ts`                 | Pure: which changes qualify, rate limits, the caption-line boundary to pause at, when a waiting pause goes stale                                     |
| Runner       | `lib/narrate/pause-runner.ts`                | Pure: pause → announce → speak → resume after 0.3 s; cancels without resuming on play, seek, key press or click                                      |
| Pause checks | `entrypoints/youtube.content/describer.ts`   | `checkPause(keyframe)`: one describe call with the changed keyframe, the one before it and a **zero-word gap**, so Ember can only answer via `pause` |
| Content side | `entrypoints/youtube.content/smart-pause.ts` | Feeds keyframes, describe calls' `pause` output and narration starts to the trigger; 100 ms tick plus a precise timer before the boundary            |

Rules (`smartPause` setting: `off`, `essential` (default) or `learning`):

1. **Qualifying change:** a keyframe `cut` (not the first keyframe after a new video or seek); in
   essential mode the cut must be cut-sized against the last keyframe (score ≥ 1, not a cut back to
   a similar shot). Learning mode takes any cut and also `drift` with score ≥ 0.6 (slides and code
   that change gradually).
2. **No gap can narrate it:** no gap with ≥ 2 s left starts within the next **10 s** (8 s in
   learning), no pause check in the last 10 s (6 s in learning) and no pause in the last **20 s** of
   video (**10 s** in learning).
3. **Ask Ember.** A pause check costs one describe call (≈ $0.0001–0.0004). `pause.needed: false` drops
   it. A regular describe call that sets `pause.needed` is used directly (no extra call) unless a gap
   follows its keyframe. Checks are refused during a backoff and for a complete cached track ($0 promise),
   and their zero-word gap means nothing is added to the shared track.
4. **Pause at a line boundary:** the end of the caption line being spoken (its last word + ≤ 0.8 s, or
   the next line's first word, from json3 word timings where available), or right away between lines;
   lines running more than 6 s are paused at the next word start. The pause fires 0.05 s early.
5. **Dropped** if narration starts after the change, the change is over 15 s old, the viewer seeks, or
   smart pause or descriptions are turned off.
6. **During the pause** the video is not ducked; "Paused for description" goes to the page's polite live
   region (on screen-reader output it is said with the description instead). Smart pause claims its own
   `pause` event so narration isn't cancelled by it. Play, seek, a key press (not a lone modifier) or a
   click stops the speech and leaves the video as the viewer put it.
7. **Log:** `paused-description` entries (`gapId` `p<ms>`) with `durationSeconds` (speech),
   `pauseSeconds` (video held) and `resumed`; `reason` when cut short. `counts.pauses`. The side panel
   lists them as _Paused for description · 6.5 s_ (or _· cancelled_), and the one being said as speaking.

Debug builds log `[BTL pause]` lines (checks, answers, boundary, cancellations).

### Verification (Dec 1, 2026)

Debug build in headed Playwright Chromium 158 (as T9a), Windows' default voice. Pause length is the time
the video was held (pause → play).

| Video                                                                   | Setting (style)       | Played                | Checks | Pauses                             | Held, avg (range)      | Boundary                                                    |
| ----------------------------------------------------------------------- | --------------------- | --------------------- | ------ | ---------------------------------- | ---------------------- | ----------------------------------------------------------- |
| Fireship, _Rust in 100 Seconds_ (`5C_HPTJg5ek`, talk-only coding video) | learning (learning)   | 0:00–2:29 (all of it) | 12     | 10 (2 cancelled on purpose, below) | **7.4 s** (5.2–10.8 s) | every pause 0.02–0.05 s before its computed line end        |
| 3Blue1Brown, _But what is a neural network?_ (`aircAruvnKk`, lecture)   | essential (essential) | 0:03–3:03             | 5      | 3                                  | **7.3 s** (6.3–7.9 s)  | 0.02–0.05 s before the line end; next line 0.02–0.7 s later |
| _Tears of Steel_ (`R6MlUcmOul8`, film with 38 gaps)                     | essential (essential) | 0:01–4:01             | 3      | 2                                  | **5.6 s** (5.2–5.9 s)  | between two lines of dialogue                               |

- **Cancellation:** a key press 1 s into a pause stopped the speech (`reason: interaction`) and the video
  stayed paused 2.5 s later; a seek did the same (`reason: seek`). Every other pause resumed by itself.
- **Live region:** "Paused for description" appeared in `#btl-live-region` at each pause.
- **What the pauses said:** Fireship: code (`let hello: Vec<i32> = (0..10).collect();`), compiler
  errors, diagrams and on-screen text; lecture: the 784-input network diagram, a "Neural network" title
  and an intro animation; film: the two cuts out to the giant robot in the street, both in dialogue with
  no gap ≥ 2 s for 8 s. On the film it never fired where a gap followed: 15 cues were spoken in gaps.
- **False triggers:** none were wrong about what was on screen, but Ember says yes to most checks
  (15 of 20 overall). 3–4 of the 15 pauses were not needed to follow the video: the lecture's intro
  animation and arguably its title card, and Fireship's crab mascot and subscribe end card. In learning
  mode Fireship stopped every ~15 s of video, adding about 40 % to its length; essential mode on the
  lecture added about 12 %.
- **Fixed during verification:** a cold Windows voice took 3.9 s to start the first pause, and the
  watchdog (timed from the request) cut it off. It is now re-armed when speech starts.
- **Spend:** about $0.009 for the three runs (Fireship $0.0052 including a second pass after the video
  looped, film $0.0026, lecture $0.0009); **$0.0106** for all T11 runs and probes (ledger $0.032737 →
  $0.043297).

### Stricter pause rule (prompt v3, T11b)

Prompt `v3` allows a pause only for new information needed to follow the content (a slide, diagram,
chart, code, on-screen text, a key step) that no gap can say in time and that hasn't been said, and
rules out routine shots, reaction shots, B-roll, intros, logos, mascots and end cards; a zero-word
gap is named as a pause check. Essential mode also needs a cut-sized cut (score ≥ 1) and looks 10 s
ahead for a gap. Same harness, same spans, the v3 API (no cached tracks, so the regular calls ran too):

| Video                                     | Checks: T11 → v3 | Ember said yes | Pauses: T11 → v3 | Unneeded pauses: T11 → v3 |
| ----------------------------------------- | ---------------- | -------------- | ---------------- | ------------------------- |
| 3Blue1Brown lecture, essential, 0:03–3:03 | 5 → 5            | 3 → **0**      | 3 → **0**        | 1–2 → 0                   |
| _Tears of Steel_, essential, 0:01–4:01    | 3 → 4            | 2 → **0**      | 2 → **0**        | 2 (arguable) → 0          |
| Fireship, learning, 0:00–2:29 (all of it) | 12 → 14          | 10 → **5**     | 10 → **5**       | 2 → 0                     |

- **Lecture:** the five checks (1:10, 2:07, 2:17, 2:38, 2:59, around T11's intro animation, network
  diagram and title card pauses) all got no; the 784-input diagram had just been described in a gap
  ("784-input, 0-9-output diagram.").
- **Film:** checks at 0:25, 3:10, 3:22 and 3:55 all got no; 14 cues were spoken in gaps, so the film
  no longer stops at all. The local guards didn't change its checks (their next 2 s gap is 16–28 s away).
- **Fireship:** it still pauses for what a learner needs: a survey chart, `let hello = "hi mom";` with
  "IMMUTABLE BY DEFAULT", `let my_dog = Pug::new();`, "NULL POINTERS, DANGLING POINTERS, RACE
  CONDITIONS" and the `println!` in `main`. No mascot or end card. Held 7.9–12.7 s.
- Overall Ember said yes to **5 of 23** checks (T11: 15 of 20).
- **Spend:** $0.0096 for the three runs (lecture $0.0018, film $0.0046, Fireship $0.0032).

Known limit: pause texts are not cached, so later viewers of a complete cached track get no pauses.
