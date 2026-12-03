import { GAP_PADDING_SECONDS } from "@btl/core";
import type { ContentScriptContext } from "wxt/utils/content-script-context";
import type { DescriptionCue, DescriptionState } from "@/lib/describe/session";
import { onMessage, sendMessage } from "@/lib/messaging";
import { Ducker } from "@/lib/narrate/ducker";
import {
  CUT_LEAD_SECONDS,
  type InterruptReason,
  type NarrationState,
  Narrator,
  type SpeechEvent,
  type SpeechPort,
  summarize,
} from "@/lib/narrate/narrator";
import { DEFAULT_NARRATION_SETTINGS, type NarrationSettings } from "@/lib/narrate/settings";
import { NarrationPlanner } from "@/lib/narrate/timing";
import { getNarrationSettings, narrationItem } from "@/lib/settings";

export interface NarratorDeps {
  video: () => HTMLVideoElement | null;
  adShowing: () => boolean;
  debug: boolean;
}

/** Fallback tick; `timeupdate` and a precise timer before each cue fill in between. */
const TICK_MS = 100;
/** Within this many wall seconds of a cue, a timer starts it on the dot. */
const PRECISE_WINDOW_S = 0.25;
/** Known cues can prepare the local voice well before its normal start time. */
const PREPARE_WINDOW_S = 6;
const MIN_PREPARE_LEAD_S = 0.35;

/** `chrome.tts` through the background; events come back as `speechEvent`. */
function createTtsPort(voiceName: () => string): SpeechPort {
  let currentId: string | null = null;
  let handler: ((event: SpeechEvent) => void) | null = null;
  onMessage("speechEvent", ({ data }) => {
    if (data.id === currentId) handler?.(data);
  });
  return {
    speak(utterance, onEvent) {
      const id = crypto.randomUUID();
      currentId = id;
      handler = onEvent;
      const fail = (error: string) => {
        if (currentId === id) onEvent({ type: "error", error });
      };
      sendMessage("speak", {
        id,
        text: utterance.text,
        rate: utterance.rate,
        voiceName: voiceName(),
      })
        .then((ok) => {
          if (!ok) fail("chrome.tts unavailable");
        })
        .catch((error) => fail(error instanceof Error ? error.message : String(error)));
    },
    cancel() {
      if (currentId) sendMessage("stopSpeaking", { id: currentId }).catch(() => {});
      currentId = null;
      handler = null;
    },
  };
}

/** A visually hidden polite live region: the user's screen reader reads cues in its own voice. */
function createLiveRegion() {
  const region = document.createElement("div");
  let timer: ReturnType<typeof setTimeout> | undefined;
  region.id = "btl-live-region";
  region.setAttribute("role", "status");
  region.setAttribute("aria-live", "polite");
  region.setAttribute("aria-atomic", "true");
  Object.assign(region.style, {
    position: "absolute",
    width: "1px",
    height: "1px",
    margin: "-1px",
    padding: "0",
    overflow: "hidden",
    clip: "rect(0 0 0 0)",
    clipPath: "inset(50%)",
    whiteSpace: "nowrap",
    border: "0",
  });
  const place = () => {
    const fullscreen = document.fullscreenElement;
    const parent =
      fullscreen && !(fullscreen instanceof HTMLMediaElement)
        ? fullscreen
        : (document.body ?? document.documentElement);
    if (region.parentNode !== parent) parent.append(region);
  };
  const clear = () => {
    clearTimeout(timer);
    region.textContent = "";
  };
  place();
  return {
    announce(text: string) {
      place();
      // Clearing first makes screen readers announce a repeated text again.
      clear();
      timer = setTimeout(() => {
        region.textContent = text;
      }, 100);
    },
    clear,
    dispose() {
      clear();
      region.remove();
    },
  };
}

function createScreenReaderPort(region: ReturnType<typeof createLiveRegion>): SpeechPort {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    speak(utterance, onEvent) {
      clearTimeout(timer);
      region.announce(utterance.text);
      onEvent({ type: "start" });
      // We can't hear the screen reader; treat it as speaking for the estimated time.
      timer = setTimeout(() => onEvent({ type: "end" }), utterance.holdMs);
    },
    cancel() {
      clearTimeout(timer);
      region.clear();
    },
  };
}

/**
 * T9b: speaks each description cue when its gap starts (`chrome.tts` or the screen reader live
 * region), ducks the video meanwhile, and keeps the narration log. Cancels speech on pause,
 * seek, video change, ads and when descriptions are turned off.
 */
export function startNarrator(ctx: ContentScriptContext, deps: NarratorDeps) {
  const log = (...args: unknown[]) => {
    if (deps.debug) console.debug("[BTL narrate]", ...args);
  };
  let settings: NarrationSettings = DEFAULT_NARRATION_SETTINGS;
  let videoId: string | null = null;
  let inAd = false;
  let ducker: Ducker | null = null;
  const planner = new NarrationPlanner<DescriptionCue>();
  const region = createLiveRegion();
  const ttsPort = createTtsPort(() => settings.voiceName);
  const screenReaderPort = createScreenReaderPort(region);

  const video = () => {
    const v = deps.video();
    return v?.isConnected ? v : null;
  };

  const narrator = new Narrator({
    port: () => (settings.output === "screen-reader" ? screenReaderPort : ttsPort),
    ducker: () => {
      const v = video();
      if (!settings.ducking || !v) return null;
      if (ducker?.media !== v) ducker = new Ducker(v, settings.duckLevel);
      ducker.level = settings.duckLevel;
      return ducker;
    },
    playback: () => {
      const v = video();
      return { time: v?.currentTime ?? 0, playbackRate: v?.playbackRate || 1 };
    },
    settings: () => settings,
    onChange: () => broadcast(),
  });

  const debugBox = deps.debug ? createNarrateDebug() : null;
  let broadcastQueued = false;
  function broadcast() {
    if (broadcastQueued) return;
    broadcastQueued = true;
    queueMicrotask(() => {
      broadcastQueued = false;
      const state = currentState();
      debugBox?.render(state);
      sendMessage("narrationStateChanged", state).catch(() => {});
    });
  }

  function currentState(): NarrationState | null {
    if (!videoId) return null;
    const speaking = narrator.speaking;
    const last = narrator.lastCue;
    return {
      videoId,
      enabled: settings.enabled,
      output: settings.output,
      speaking: speaking
        ? {
            gapId: speaking.cue.gapId,
            text: speaking.cue.text,
            repeat: speaking.repeat,
            ...(speaking.pause ? { pause: true } : {}),
          }
        : null,
      ducked: !!ducker?.ducked,
      speechFactor: narrator.speechFactor,
      lastCue: last ? { gapId: last.gapId, text: last.text } : null,
      counts: summarize(narrator.log),
      log: [...narrator.log],
      updatedAt: Date.now(),
    };
  }
  onMessage("getNarrationState", () => currentState());

  const interrupt = (reason: InterruptReason) => {
    if (narrator.speaking) log("interrupted:", reason);
    narrator.interrupt(reason);
  };

  let preciseTimer: ReturnType<typeof setTimeout> | undefined;
  let preparedCue: string | undefined;
  function tick() {
    clearTimeout(preciseTimer);
    if (!videoId || !settings.enabled) return;
    const v = video();
    if (!v) return;
    if (deps.adShowing()) {
      if (!inAd) {
        inAd = true;
        preparedCue = undefined;
        interrupt("ad");
      }
      return;
    }
    if (inAd) {
      inAd = false;
      planner.seek(v.currentTime);
    }
    if (v.paused || v.seeking) return;
    const playbackRate = v.playbackRate || 1;
    const time = v.currentTime;
    if (narrator.enforceGapEnd(time)) log(`cut at dialogue ${time.toFixed(2)}s`);
    for (const decision of planner.tick({
      time,
      playbackRate,
      rate: settings.rate,
      busy: narrator.speaking !== null,
      speechFactor: settings.output === "tts" ? narrator.speechFactor : 1,
    })) {
      const { cue } = decision;
      if (decision.action === "speak") {
        log(`speak ${cue.gapId} at ${time.toFixed(2)}s (gap ${cue.start}–${cue.end}): ${cue.text}`);
        narrator.speak(cue);
      } else {
        log(`${decision.action} ${cue.gapId} at ${time.toFixed(2)}s (gap ${cue.start}–${cue.end})`);
        narrator.skip(cue, decision.action);
      }
    }
    const speaking = narrator.speaking;
    const nextCue = planner.nextCue(time);
    const untilCue = nextCue ? nextCue.start - time : Infinity;
    if (
      settings.output === "tts" &&
      !speaking &&
      nextCue &&
      preparedCue !== nextCue.gapId &&
      untilCue / playbackRate >= MIN_PREPARE_LEAD_S &&
      untilCue / playbackRate <= PREPARE_WINDOW_S
    ) {
      preparedCue = nextCue.gapId;
      void sendMessage("prepareSpeech", { voiceName: settings.voiceName }).catch(() => {});
    }
    const deadline =
      settings.output === "tts" && speaking && !speaking.repeat && !speaking.pause
        ? speaking.cue.end + GAP_PADDING_SECONDS - CUT_LEAD_SECONDS - time
        : null;
    const next = Math.min(untilCue, deadline ?? Infinity);
    if (next / playbackRate < PRECISE_WINDOW_S) {
      preciseTimer = setTimeout(tick, (Math.max(0, next) / playbackRate) * 1000 + 5);
    }
  }

  function applySettings(next: NarrationSettings) {
    const previous = settings;
    if (previous.enabled && !next.enabled) interrupt("disabled");
    const voiceChanged = previous.output !== next.output || previous.voiceName !== next.voiceName;
    if (voiceChanged) {
      interrupt("output-change");
      narrator.resetSpeechCalibration();
      preparedCue = undefined;
    }
    settings = next;
    if (!previous.enabled && next.enabled) {
      preparedCue = undefined;
      const v = video();
      if (v && !deps.adShowing()) planner.seek(v.currentTime);
    }
    if (!next.ducking) ducker?.restore();
    broadcast();
  }
  void getNarrationSettings().then(applySettings);
  const unwatch = narrationItem.watch(() => {
    void getNarrationSettings().then(applySettings);
  });
  ctx.onInvalidated(() => {
    unwatch();
    narrator.interrupt("disabled");
    clearTimeout(preciseTimer);
    ttsPort.cancel();
    region.dispose();
    ducker?.restore();
  });

  onMessage("narrationCommand", ({ data }) => {
    if (data.command === "toggle") {
      applySettings({ ...settings, enabled: data.enabled });
      narrator.announce(`Audio descriptions ${data.enabled ? "on" : "off"}`);
      log("toggle", data.enabled);
    } else {
      log("repeat", narrator.lastCue?.gapId ?? "(none)");
      if (!narrator.repeat()) narrator.announce("No description yet");
    }
  });

  const isMain = (target: EventTarget | null) => target === video() && !deps.adShowing();
  const on = (type: string, handler: () => void) =>
    ctx.addEventListener(
      document,
      type as keyof DocumentEventMap,
      (event) => {
        if (isMain(event.target)) handler();
      },
      { capture: true },
    );
  /** Smart pause's own `video.pause()`: returns true for it, so narration isn't cancelled. */
  let ownPause: (() => boolean) | null = null;
  on("pause", () => {
    clearTimeout(preciseTimer);
    if (ownPause?.()) return;
    interrupt("pause");
  });
  on("seeking", () => {
    clearTimeout(preciseTimer);
    preparedCue = undefined;
    interrupt("seek");
    const v = video();
    if (v) planner.seek(v.currentTime);
  });
  on("seeked", tick);
  on("playing", tick);
  on("ratechange", tick);
  on("timeupdate", tick);
  ctx.addEventListener(
    document,
    "volumechange",
    (event) => {
      if (ducker && event.target === (ducker.media as object)) ducker.observe();
    },
    { capture: true },
  );
  ctx.setInterval(tick, TICK_MS);

  return {
    /** Feed every description state change. */
    onDescription(state: DescriptionState | null) {
      const id = state?.videoId ?? null;
      if (id !== videoId) {
        if (narrator.speaking) log("interrupted: video-change");
        narrator.reset();
        planner.reset();
        preparedCue = undefined;
        ducker?.restore();
        videoId = id;
        inAd = false;
      }
      if (!state) {
        broadcast();
        return;
      }
      const v = video();
      const time = v && !deps.adShowing() ? v.currentTime : null;
      planner.setCues(state.cues, time);
      broadcast();
    },
    get enabled() {
      return settings.enabled;
    },
    get settings(): NarrationSettings {
      return settings;
    },
    get narrator() {
      return narrator;
    },
    /** Writes to the page's polite live region (screen readers read it). */
    announce(text: string) {
      region.announce(text);
    },
    /** Lets smart pause claim the `pause` events it causes. */
    setOwnPauseFilter(filter: () => boolean) {
      ownPause = filter;
    },
    broadcast,
  };
}

/** Debug-only box: what's being said, the last outcomes and the counts. */
function createNarrateDebug() {
  const box = document.createElement("div");
  box.id = "btl-narrate-debug";
  box.setAttribute("aria-hidden", "true");
  Object.assign(box.style, {
    position: "fixed",
    right: "8px",
    bottom: "8px",
    zIndex: "2147483647",
    maxWidth: "420px",
    padding: "8px 10px",
    font: "12px/1.4 ui-monospace, monospace",
    color: "#fff",
    background: "rgba(0, 60, 20, 0.85)",
    borderRadius: "6px",
    pointerEvents: "none",
    whiteSpace: "pre-wrap",
  });
  return {
    render(state: NarrationState | null) {
      if (!box.isConnected) (document.body ?? document.documentElement).append(box);
      if (!state) {
        box.textContent = "BTL narrate: idle";
        box.dataset.btlState = "";
        return;
      }
      const c = state.counts;
      box.textContent = [
        `BTL narrate · ${state.enabled ? "on" : "off"} · ${state.output}${state.ducked ? " · ducked" : ""}`,
        `spoken ${c.spoken} · late ${c.skippedLate} · overlap ${c.skippedOverlap} · rate ${c.skippedRate} · interrupted ${c.interrupted} (cut ${c.cutAtDialogue}) · paused ${c.pauses} · talk-over ${c.talkOver}/${c.measured} · ×${state.speechFactor}`,
        state.speaking ? `▶ ${state.speaking.text}` : "",
        ...state.log
          .slice(-3)
          .map(
            (e) =>
              `  ${e.gapId} ${e.outcome}${e.repeat ? " (repeat)" : ""}${e.durationSeconds !== undefined ? ` ${e.durationSeconds}s/${e.availableSeconds ?? "-"}s` : ""}`,
          ),
      ]
        .filter(Boolean)
        .join("\n");
      box.dataset.btlState = JSON.stringify(state);
    },
  };
}
