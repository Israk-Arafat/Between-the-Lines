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
