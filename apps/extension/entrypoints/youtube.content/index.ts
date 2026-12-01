import { type IsolatedToMain, readMainMessage, toMain } from "@/lib/captions/bridge";
import { CaptionStore } from "@/lib/captions/store";
import { parseGetTranscript } from "@/lib/captions/transcript";
import { videoIdFromPageUrl } from "@/lib/captions/urls";
import { onMessage, sendMessage } from "@/lib/messaging";
import { createDebugOverlay } from "./debug-overlay";
import { startDescriber } from "./describer";
import { startNarrator } from "./narrator";
import { startSmartPause } from "./smart-pause";
import { readTranscriptPanel } from "./transcript-panel";

/** How long to wait for the player's own caption fetch before turning captions on ourselves. */
const PASSIVE_WAIT_MS = 2000;
/** How long captions stay on (hidden if the user had them off) while the player fetches. */
const ENABLE_HOLD_MS = 3000;
/** How long to wait for a timedtext capture after asking the player to turn captions on. */
const ENABLE_WAIT_MS = 6000;

const DEBUG = import.meta.env.DEV || import.meta.env.WXT_BTL_DEBUG === "true";

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      resolve();
    });
  });

export default defineContentScript({
  matches: ["*://www.youtube.com/*", "*://m.youtube.com/*"],
  runAt: "document_start",
  main(ctx) {
    const log = (...args: unknown[]) => {
      if (DEBUG) console.debug("[BTL captions]", ...args);
    };
    const overlay = DEBUG ? createDebugOverlay() : null;
    let describer: ReturnType<typeof startDescriber> | null = null;
    let smartPause: ReturnType<typeof startSmartPause> | null = null;

    const store = new CaptionStore((state) => {
      overlay?.render(state);
      describer?.onCaptions(state);
      smartPause?.onCaptions(state);
      sendMessage("captionStateChanged", state).catch(() => {
        // No extension page is listening yet.
      });
    });
    onMessage("getCaptionState", () => store.state);

    const postToMain = (msg: IsolatedToMain) => window.postMessage(toMain(msg), location.origin);

    let run: AbortController | null = null;
    let transcriptCaptured = false;
    let enableStatus: string | null = null;

    const currentVideoId = () => store.state?.videoId ?? null;
    const hasTimedText = () => store.state?.source === "timedtext";

    function mainVideo(): HTMLVideoElement | null {
      return document.querySelector<HTMLVideoElement>("#movie_player video, video");
    }

    function adShowing(): boolean {
      return !!document.querySelector("#movie_player.ad-showing, .ad-showing");
    }

    function pageTitle(): string {
      return document.title.replace(/^\(\d+\)\s*/, "").replace(/ - YouTube$/, "");
    }

    async function waitUntilReady(signal: AbortSignal): Promise<void> {
      while (!signal.aborted) {
        const video = mainVideo();
        if (video && video.readyState >= 1 && !adShowing()) return;
        await sleep(500, signal);
      }
    }

    async function waitFor(check: () => boolean, ms: number, signal: AbortSignal) {
      const deadline = Date.now() + ms;
      while (!signal.aborted && Date.now() < deadline && !check()) await sleep(200, signal);
      return check();
    }

    /** Passive capture → turn captions on briefly → transcript panel → none. */
    async function acquire(videoId: string, signal: AbortSignal) {
      await waitUntilReady(signal);
      const video = mainVideo();
      if (video && Number.isFinite(video.duration))
        store.updateMeta(videoId, { duration: video.duration });
      if (await waitFor(hasTimedText, PASSIVE_WAIT_MS, signal)) return;
      if (signal.aborted) return;

      for (const method of ["api", "button"] as const) {
        log(`no caption capture yet; turning captions on briefly (${method})`);
        store.setStatus(videoId, "enabling-captions");
        enableStatus = null;
        postToMain({ type: "enable-captions", videoId, holdMs: ENABLE_HOLD_MS, method });
        const done = () =>
          hasTimedText() || (enableStatus !== null && enableStatus !== "requested");
        await waitFor(done, ENABLE_WAIT_MS, signal);
        if (hasTimedText() || signal.aborted) return;
        if (enableStatus === "no-tracks") break;
        // Wait for the restore before the next attempt so the user's setting is read correctly.
        if (enableStatus === "requested")
          await waitFor(() => enableStatus !== "requested", 3000, signal);
      }

      log("no timedtext captured (enable:", enableStatus, "); trying the transcript panel");
      store.setStatus(videoId, "reading-transcript");
      const rows = await readTranscriptPanel({ signal, captured: () => transcriptCaptured });
      if (signal.aborted) return;
      if (rows.length) store.addTranscript(videoId, rows);
      if (store.state?.source === "none") store.setStatus(videoId, "unavailable");
    }

    function onLocation() {
      const videoId = videoIdFromPageUrl(location.href);
      if (videoId === currentVideoId()) return;
      run?.abort();
      run = null;
      transcriptCaptured = false;
      if (!videoId) {
        store.clear();
        return;
      }
      log("video", videoId);
      store.startVideo(videoId, { title: pageTitle() });
      run = new AbortController();
      postToMain({ type: "sync" });
      acquire(videoId, run.signal).catch((error) => log("capture failed", error));
    }

    ctx.addEventListener(window, "message", (event) => {
      if (event.source !== window) return;
      const msg = readMainMessage(event.data);
      if (!msg) return;
      const videoId = currentVideoId();
      switch (msg.type) {
        case "timedtext": {
          const id = store.addTimedText(msg.url, msg.body);
          log("timedtext", id ?? "(empty or unparsable)", msg.url.slice(0, 160));
          break;
        }
        case "transcript": {
          if (!videoId) break;
          try {
            const rows = parseGetTranscript(msg.body);
            transcriptCaptured = rows.length > 0;
            if (store.addTranscript(videoId, rows)) log("transcript response", rows.length, "rows");
          } catch {
            log("unparsable get_transcript response");
          }
          break;
        }
        case "video":
          if (msg.videoId === videoId) {
            store.updateMeta(videoId, { title: msg.title, duration: msg.duration });
          }
          break;
        case "enable-result":
          if (msg.videoId === videoId) {
            enableStatus = msg.status;
            log("enable captions:", msg.status, msg.detail ?? "");
          }
          break;
      }
    });

    ctx.addEventListener(document, "yt-navigate-finish" as keyof DocumentEventMap, onLocation);
    ctx.addEventListener(window, "wxt:locationchange", onLocation);
    ctx.addEventListener(
      document,
      "loadedmetadata",
      (event) => {
        const id = currentVideoId();
        const target = event.target;
        if (
          id &&
          target instanceof HTMLVideoElement &&
          Number.isFinite(target.duration) &&
          !adShowing()
        ) {
          store.updateMeta(id, { duration: target.duration });
        }
      },
      { capture: true },
    );
    const narrator = startNarrator(ctx, { video: mainVideo, adShowing, debug: DEBUG });
    onMessage("getPlayback", () => {
      const videoId = currentVideoId();
      const video = mainVideo();
      if (!videoId || !video) return null;
      const ad = adShowing();
      return {
        videoId,
        time: ad ? 0 : video.currentTime,
        duration: store.state?.duration || (Number.isFinite(video.duration) ? video.duration : 0),
        paused: video.paused,
        playbackRate: video.playbackRate || 1,
        ad,
      };
    });
    onMessage("seekTo", ({ data }) => {
      const video = mainVideo();
      if (!currentVideoId() || !video || adShowing() || !Number.isFinite(data.time)) return false;
      video.currentTime = Math.max(0, data.time);
      return true;
    });
    describer = startDescriber(ctx, {
      video: mainVideo,
      adShowing,
      captions: () => store.state,
      enabled: () => narrator.enabled,
      onState: (state) => narrator.onDescription(state),
      onKeyframe: (keyframe, first) => smartPause?.onKeyframe(keyframe, first),
      onDescribePause: (pause, frameTime) => smartPause?.onDescribePause(pause, frameTime),
      debug: DEBUG,
    });
    const { checkPause, session } = describer;
    smartPause = startSmartPause(ctx, {
      video: mainVideo,
      adShowing,
      captions: () => store.state,
      narration: narrator,
      checkPause,
      noteSpoken: (text) => session.noteSpoken(text),
      debug: DEBUG,
    });
    onLocation();
  },
});
