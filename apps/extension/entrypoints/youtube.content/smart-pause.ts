import type { Pause } from "@btl/core";
import type { ContentScriptContext } from "wxt/utils/content-script-context";
import type { CaptionState } from "@/lib/captions/store";
import type { Keyframe } from "@/lib/describe/session";
import { PAUSE_ANNOUNCEMENT, PauseRunner } from "@/lib/narrate/pause-runner";
import { SmartPauseTrigger } from "@/lib/narrate/smart-pause";
import type { startNarrator } from "./narrator";

export interface SmartPauseDeps {
  video: () => HTMLVideoElement | null;
  adShowing: () => boolean;
  captions: () => CaptionState | null;
  narration: ReturnType<typeof startNarrator>;
  /** The describer's pause check for a keyframe. */
  checkPause: (keyframe: Keyframe) => Promise<Pause | null>;
  /** Text said outside a gap, for the describe context. */
  noteSpoken: (text: string) => void;
  debug: boolean;
}

const TICK_MS = 100;
/** Within this many wall seconds of the boundary, a timer pauses on the dot. */
const PRECISE_WINDOW_S = 0.25;
/** Keys that don't count as the viewer interacting (modifiers, screen reader keys). */
const IGNORED_KEYS = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock", "Insert", "NumLock"]);

/**
 * T11: smart pause. When an important visual change has no dialogue gap to be described in,
 * pause the video at the end of the current caption line, say the description, and resume.
 * Decisions are `SmartPauseTrigger`'s; `PauseRunner` runs the pause itself.
 */
export function startSmartPause(ctx: ContentScriptContext, deps: SmartPauseDeps) {
  const log = (...args: unknown[]) => {
    if (deps.debug) console.debug("[BTL pause]", ...args);
  };
  const { narration } = deps;
  const narrator = narration.narrator;
  const trigger = new SmartPauseTrigger();
  let videoId: string | null = null;
  let lastNarrated: string | null = null;

  const video = () => {
    const v = deps.video();
    return v?.isConnected ? v : null;
  };
  const active = () =>
    narration.settings.enabled && narration.settings.smartPause !== "off" && !!videoId;
  const captionsReady = () => {
    const c = deps.captions();
    return c && c.videoId === videoId && c.status === "ready" && c.cues.length > 0 ? c : null;
  };

  const runner = new PauseRunner({
    player: video,
    speak: (cue, done) => {
      log(`paused at ${cue.start.toFixed(2)}s: ${cue.text}`);
      deps.noteSpoken(cue.text);
      narrator.speak(cue, {
        pause: true,
        screenReaderPrefix: `${PAUSE_ANNOUNCEMENT}.`,
        onDone: (entry) => {
          log(`pause speech ended (${entry.reason ?? "spoken"})`);
          done(entry);
        },
      });
    },
    stopSpeech: (reason) => narrator.interrupt(reason),
    // On screen-reader output the announcement is said with the description itself.
    announce: (text) => {
      if (narration.settings.output === "tts") narration.announce(text);
    },
    onChange: () => narration.broadcast(),
  });
  narration.setOwnPauseFilter(() => runner.onPauseEvent());

  let preciseTimer: ReturnType<typeof setTimeout> | undefined;
  function tick() {
    trigger.setMode(active() ? narration.settings.smartPause : "off");
    const v = video();
    if (!active() || !v || runner.running || deps.adShowing() || v.paused || v.seeking) return;
    const time = v.currentTime;
    const speaking = narrator.speaking;
    if (speaking && !speaking.repeat && !speaking.pause && speaking.cue.gapId !== lastNarrated) {
      lastNarrated = speaking.cue.gapId;
      trigger.noteNarrated(time);
    }
    const due = trigger.tick(time, speaking !== null);
    if (due) {
      log(
        `pause due at ${time.toFixed(2)}s (boundary ${due.at.toFixed(2)}s, change ${due.changeTime.toFixed(1)}s, ${due.source})`,
      );
      runner.start(due);
      return;
    }
    const next = trigger.dueIn(time);
    clearTimeout(preciseTimer);
    const rate = v.playbackRate || 1;
    if (next !== null && next / rate < PRECISE_WINDOW_S) {
      preciseTimer = setTimeout(tick, (next / rate) * 1000 + 5);
    }
  }
  ctx.setInterval(tick, TICK_MS);

  async function onKeyframe(keyframe: Keyframe, first: boolean) {
    if (first || !active() || runner.running) return;
    const captions = captionsReady();
    if (!captions) return;
    trigger.setMode(narration.settings.smartPause);
    const check = trigger.onChange(
      { time: keyframe.timestamp, kind: keyframe.kind, score: keyframe.score },
      captions.gaps,
    );
    if (!check) return;
    log(`no gap for the ${check.kind} at ${check.changeTime.toFixed(1)}s; checking`);
    const pause = await deps.checkPause(keyframe);
    const v = video();
    const now = captionsReady();
    if (!v || !now) return;
    if (trigger.onCheckResult(check.id, pause, v.currentTime, now.cues)) {
      log(`pause ready, due in ${trigger.dueIn(v.currentTime)?.toFixed(2)}s`);
    }
  }

  function onDescribePause(pause: Pause, frameTime: number) {
    const v = video();
    const captions = captionsReady();
    if (!active() || !v || !captions) return;
    trigger.setMode(narration.settings.smartPause);
    if (trigger.onDescribePause(pause, frameTime, v.currentTime, captions.cues, captions.gaps)) {
      log(`pause from a describe call for ${frameTime.toFixed(1)}s`);
    }
  }

  const isMain = (target: EventTarget | null) => target === video() && !deps.adShowing();
  const onVideo = (type: string, handler: () => void) =>
    ctx.addEventListener(
      document,
      type as keyof DocumentEventMap,
      (event) => {
        if (isMain(event.target)) handler();
      },
      { capture: true },
    );
  onVideo("play", () => {
    if (runner.running) log("viewer pressed play: pause cancelled");
    runner.onPlayEvent();
  });
  onVideo("seeking", () => {
    runner.onSeek();
    trigger.seek();
  });
  const interaction = (event: Event) => {
    if (!runner.running) return;
    if (event instanceof KeyboardEvent && IGNORED_KEYS.has(event.key)) return;
    log(`viewer ${event.type}: pause cancelled`);
    runner.onInteraction();
  };
  ctx.addEventListener(document, "keydown", interaction, { capture: true });
  ctx.addEventListener(document, "pointerdown", interaction, { capture: true });
  ctx.onInvalidated(() => runner.cancel("disabled"));

  return {
    onKeyframe: (keyframe: Keyframe, first: boolean) => void onKeyframe(keyframe, first),
    onDescribePause,
    /** Feed every caption state change; a new video forgets everything. */
    onCaptions(state: CaptionState | null) {
      const id = state?.videoId ?? null;
      if (id === videoId) return;
      runner.cancel("video-change");
      trigger.reset();
      videoId = id;
      lastNarrated = null;
    },
  };
}
