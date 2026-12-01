import type { Pause } from "@btl/core";
import type { ContentScriptContext } from "wxt/utils/content-script-context";
import type { CaptionState } from "@/lib/captions/store";
import type { DescribeOutcome, LiveDescribeRequest, TrackOutcome } from "@/lib/describe/api";
import type { PlannedCall } from "@/lib/describe/plan";
import { CAPTION_LOOKAHEAD_S, CAPTION_LOOKBACK_S, captionContext } from "@/lib/describe/plan";
import {
  type DescribeTicket,
  DescriptionSession,
  type DescriptionState,
  type Keyframe,
} from "@/lib/describe/session";
import { type DescribeResultEvent, onMessage, sendMessage } from "@/lib/messaging";
import { describeModeItem, getDescribeMode } from "@/lib/settings";
import { createDescribeDebug } from "./describe-debug";
import { canSample, createFrameSampler, SAMPLE_INTERVAL_MS } from "./sampler";

export interface DescriberDeps {
  video: () => HTMLVideoElement | null;
  adShowing: () => boolean;
  captions: () => CaptionState | null;
  /** Descriptions turned off (Alt+Shift+D): no live describe calls. */
  enabled?: () => boolean;
  /** Every description state change, in this script (the narrator). */
  onState?: (state: DescriptionState | null) => void;
  /** Every keyframe; `first` is the first after a new video or seek (not a change). */
  onKeyframe?: (keyframe: Keyframe, first: boolean) => void;
  /** A regular describe call asked for a pause; `frameTime` is the keyframe it is about. */
  onDescribePause?: (pause: Pause, frameTime: number) => void;
  debug: boolean;
}

/** A pause check's synthetic gap: zero words, so the model can only answer through `pause`. */
const PAUSE_CHECK_GAP_SECONDS = 0.5;
const round3 = (n: number) => Math.round(n * 1000) / 1000;

const networkError = (error: unknown) => ({
  ok: false as const,
  error: {
    code: "network" as const,
    message: error instanceof Error ? error.message : String(error),
  },
});

/**
 * T9a: produces description cues for the tab's current video. Loads the shared track first
 * (a complete track means no live calls at all), then samples frames and asks the background to
 * describe the next gaps about 4 s before each starts. Speaking the cues is T9b's job.
 */
export function startDescriber(ctx: ContentScriptContext, deps: DescriberDeps) {
  const log = (...args: unknown[]) => {
    if (deps.debug) console.debug("[BTL describe]", ...args);
  };
  const debugBox = deps.debug ? createDescribeDebug() : null;

  const session = new DescriptionSession((state) => {
    debugBox?.render(state);
    deps.onState?.(state);
    sendMessage("descriptionStateChanged", state).catch(() => {
      // No extension page is listening.
    });
  });
  onMessage("getDescriptionState", () => session.state);
  const sampler = createFrameSampler({
    video: deps.video,
    adShowing: deps.adShowing,
    onKeyframe: (keyframe: Keyframe, first: boolean) => {
      session.addKeyframe(keyframe);
      log(`keyframe ${keyframe.timestamp.toFixed(1)}s ${keyframe.kind}`);
      deps.onKeyframe?.(keyframe, first);
    },
    log,
    forceCapture: () => deps.debug && document.documentElement.dataset.btlFrameSource === "capture",
  });
  onMessage("getFrameStatus", () => ({
    source: sampler.source,
    captureError: sampler.captureError,
  }));

  let videoId: string | null = null;

  async function begin(id: string) {
    videoId = id;
    const mode = await getDescribeMode();
    if (videoId !== id) return;
    const epoch = session.start(id, mode);
    sampler.reset();
    const captions = deps.captions();
    if (captions?.videoId === id) session.setCaptions(captions);
    const started = performance.now();
    const outcome: TrackOutcome = await sendMessage("fetchTrack", { videoId: id, mode }).catch(
      networkError,
    );
    const cache = outcome.ok ? (outcome.track?.status ?? "none") : outcome.error.code;
    log(`track cache ${cache} (${Math.round(performance.now() - started)} ms)`);
    session.applyTrack(id, epoch, outcome);
  }

  async function send({ ticket, call }: { ticket: DescribeTicket; call: PlannedCall<Keyframe> }) {
    const state = session.state;
    const first = call.gaps[0];
    const lastGap = call.gaps.at(-1);
    if (!state || !first || !lastGap) return;
    const captions = deps.captions();
    const from = Math.min(call.keyframes[0]?.timestamp ?? first.start, first.start);
    const { registry, recentCues } = session.context;
    const request: LiveDescribeRequest = {
      videoId: state.videoId,
      title: (captions?.title || document.title).slice(0, 300),
      mode: state.mode,
      registry,
      recentCues,
      captions: captions
        ? captionContext(
            captions.cues,
            from - CAPTION_LOOKBACK_S,
            lastGap.end + CAPTION_LOOKAHEAD_S,
          )
        : "",
      gaps: call.gaps,
      frames: call.keyframes.map((k) => ({
        time: Math.round(k.timestamp * 1000) / 1000,
        image: k.image,
      })),
    };
    const sentAt = deps.video()?.currentTime ?? 0;
    debugBox?.sent(call.gaps);
    log(
      `describe ${ticket.gapIds.join(",")} at ${sentAt.toFixed(1)}s, ` +
        `${request.frames.length} frames, first gap in ${(first.start - sentAt).toFixed(1)}s`,
    );
    const outcome: DescribeOutcome = await sendMessage("describe", request).catch(networkError);
    const now = deps.video()?.currentTime ?? 0;
    if (!session.resolve(ticket, outcome)) {
      log("stale describe response ignored", ticket.videoId);
      return;
    }
    if (!outcome.ok) {
      log("describe failed", outcome.error);
      return;
    }
    const { response, latencyMs } = outcome;
    const event: DescribeResultEvent = {
      videoId: ticket.videoId,
      gapIds: ticket.gapIds,
      cueCount: response.cues.length,
      costUsd: response.costUsd,
      usage: response.usage,
      latencyMs,
      leadSeconds: Math.round((first.start - now) * 100) / 100,
    };
    debugBox?.result(event);
    sendMessage("describeResult", event).catch(() => {});
    log(
      `cues ${response.cues.length}/${ticket.gapIds.length} in ${latencyMs} ms, ` +
        `$${response.costUsd.toFixed(6)}, lead ${event.leadSeconds}s`,
      response.cues.map((c) => `${c.gapId}: ${c.text}`),
    );
    if (response.pause.needed) {
      const frame = request.frames[response.pause.afterFrame] ?? request.frames.at(-1);
      log(`describe asked for a pause after ${frame?.time}s: ${response.pause.text}`);
      if (frame) deps.onDescribePause?.(response.pause, frame.time);
    }
  }

  /**
   * Smart pause: asks the model whether the change at `keyframe` needs a pause, with the
   * keyframe before it for contrast and a zero-word gap (nothing is cached for later viewers).
   * Null when calls are refused or the call failed.
   */
  async function checkPause(keyframe: Keyframe): Promise<Pause | null> {
    const state = session.state;
    const ticket = session.beginPauseCheck();
    if (!state || !ticket) return null;
    const t = keyframe.timestamp;
    const before = session.bufferedKeyframes.filter((k) => k.timestamp < t).at(-1);
    const captions = deps.captions();
    const { registry, recentCues } = session.context;
    const request: LiveDescribeRequest = {
      videoId: state.videoId,
      title: (captions?.title || document.title).slice(0, 300),
      mode: state.mode,
      registry,
      recentCues,
      captions: captions
        ? captionContext(captions.cues, t - CAPTION_LOOKBACK_S, t + CAPTION_LOOKAHEAD_S)
        : "",
      gaps: [
        {
          id: `g${Math.round(t * 1000)}`,
          start: round3(t),
          end: round3(t + PAUSE_CHECK_GAP_SECONDS),
          maxWords: 0,
        },
      ],
      frames: [before, keyframe]
        .filter((k): k is Keyframe => !!k)
        .map((k) => ({ time: round3(k.timestamp), image: k.image })),
    };
    log(`pause check for ${t.toFixed(1)}s ${keyframe.kind}, ${request.frames.length} frames`);
    const outcome: DescribeOutcome = await sendMessage("describe", request).catch(networkError);
    if (!session.resolvePauseCheck(ticket, outcome)) return null;
    if (!outcome.ok) {
      log("pause check failed", outcome.error);
      return null;
    }
    const { response, latencyMs } = outcome;
    const event: DescribeResultEvent = {
      videoId: ticket.videoId,
      gapIds: [],
      cueCount: 0,
      costUsd: response.costUsd,
      usage: response.usage,
      latencyMs,
      leadSeconds: 0,
      pauseCheck: true,
    };
    sendMessage("describeResult", event).catch(() => {});
    log(
      `pause check ${response.pause.needed ? "YES" : "no"} in ${latencyMs} ms, ` +
        `$${response.costUsd.toFixed(6)}${response.pause.needed ? `: ${response.pause.text}` : ""}`,
    );
    return response.pause;
  }

  const unwatchMode = describeModeItem.watch(() => {
    if (videoId) void begin(videoId);
  });
  ctx.onInvalidated(unwatchMode);

  // A seek makes buffered keyframes stale; done gaps stay done.
  ctx.addEventListener(
    document,
    "seeking",
    (event) => {
      if (event.target !== deps.video()) return;
      sampler.reset();
      session.seek();
    },
    { capture: true },
  );

  ctx.setInterval(async () => {
    await sampler.sample();
    debugBox?.frames(sampler.source, sampler.stats.keyframes);
    session.tick();
    const video = deps.video();
    if (!video || !canSample(video, deps.adShowing())) return;
    if (deps.enabled && !deps.enabled()) return;
    const planned = session.plan(video.currentTime, video.playbackRate);
    if (planned) void send(planned);
  }, SAMPLE_INTERVAL_MS);

  return {
    /** Feed every caption state change; a new video id starts a new description session. */
    onCaptions(state: CaptionState | null) {
      if (!state) {
        videoId = null;
        sampler.reset();
        session.clear();
        return;
      }
      if (state.videoId !== videoId) {
        void begin(state.videoId);
        return;
      }
      session.setCaptions(state);
    },
    get session() {
      return session;
    },
    checkPause,
  };
}
