import { ChangeDetector, type Thumbnail, toThumbnail } from "@btl/core";
import { encodeKeyframe } from "@/lib/describe/frames";
import type { Keyframe } from "@/lib/describe/session";
import { sendMessage } from "@/lib/messaging";

/** Plan 5.2: one sample every 500 ms while playing. */
export const SAMPLE_INTERVAL_MS = 500;
/** Frames are first drawn this small for the 64×36 thumbnail (letterbox detection needs some detail). */
const THUMB_SOURCE_W = 160;
const THUMB_SOURCE_H = 90;

export interface FrameSamplerDeps {
  video: () => HTMLVideoElement | null;
  adShowing: () => boolean;
  /** `first`: the first keyframe after a reset (new video, seek), not a change on screen. */
  onKeyframe: (keyframe: Keyframe, first: boolean) => void;
  log: (...args: unknown[]) => void;
  /** Debug: skip the canvas path and use captureVisibleTab. */
  forceCapture?: () => boolean;
}

export type FrameSource = "canvas" | "capture";

/** True when sampling makes sense: playing, visible, main video (not an ad). */
export function canSample(video: HTMLVideoElement | null, adShowing: boolean): boolean {
  return (
    !!video &&
    !video.paused &&
    !video.ended &&
    !video.seeking &&
    video.readyState >= 2 &&
    video.videoWidth > 0 &&
    document.visibilityState === "visible" &&
    !adShowing
  );
}

/**
 * Samples the playing video into core's ChangeDetector and keeps a 512 px JPEG of each keyframe.
 * Draws the `<video>` to an OffscreenCanvas; if that throws (tainted canvas), switches to the
 * background's `captureVisibleTab` cropped to the player for the rest of the page's life.
 */
export function createFrameSampler(deps: FrameSamplerDeps) {
  const detector = new ChangeDetector();
  const thumbCanvas = new OffscreenCanvas(THUMB_SOURCE_W, THUMB_SOURCE_H);
  const thumbCtx = thumbCanvas.getContext("2d", { willReadFrequently: true });
  let source: FrameSource = "canvas";
  let busy = false;
  let generation = 0;
  let samples = 0;
  let keyframes = 0;
  let captureError: string | null = null;
  let fresh = true;

  const emit = (keyframe: Keyframe) => {
    const first = fresh;
    fresh = false;
    deps.onKeyframe(keyframe, first);
  };

  function thumbnailOf(image: CanvasImageSource): Thumbnail {
    if (!thumbCtx) throw new Error("2D canvas unavailable");
    thumbCtx.drawImage(image, 0, 0, THUMB_SOURCE_W, THUMB_SOURCE_H);
    // Throws a SecurityError when the canvas is tainted by cross-origin video.
    const { data } = thumbCtx.getImageData(0, 0, THUMB_SOURCE_W, THUMB_SOURCE_H);
    return toThumbnail(data, THUMB_SOURCE_W, THUMB_SOURCE_H);
  }

  async function fromCanvas(video: HTMLVideoElement, time: number, gen: number) {
    let thumb: Thumbnail;
    try {
      thumb = thumbnailOf(video);
    } catch (error) {
      source = "capture";
      deps.log("canvas capture failed; falling back to captureVisibleTab", error);
      return;
    }
    const event = detector.feed(time, thumb);
    if (!event) return;
    const rect = { x: 0, y: 0, width: video.videoWidth, height: video.videoHeight };
    const image = await encodeKeyframe(video, rect);
    if (gen !== generation) return;
    keyframes++;
    emit({ timestamp: time, kind: event.kind, score: event.score, image });
  }

  async function fromCapture(video: HTMLVideoElement, time: number, gen: number) {
    const r = video.getBoundingClientRect();
    const rect = { x: r.x, y: r.y, width: r.width, height: r.height };
    const shot = await sendMessage("captureFrame", { rect, dpr: devicePixelRatio });
    if (!shot.ok) {
      captureError = shot.error;
      deps.log("captureVisibleTab failed:", shot.error);
      return;
    }
    captureError = null;
    if (gen !== generation) return;
    const bitmap = await createImageBitmap(await (await fetch(shot.image)).blob());
    const event = detector.feed(time, thumbnailOf(bitmap));
    bitmap.close();
    if (!event || gen !== generation) return;
    keyframes++;
    emit({ timestamp: time, kind: event.kind, score: event.score, image: shot.image });
  }

  return {
    get source(): FrameSource {
      return source;
    },
    get stats() {
      return { samples, keyframes, source };
    },
    /** The last `captureVisibleTab` failure (e.g. no `activeTab` / `<all_urls>`), if any. */
    get captureError(): string | null {
      return captureError;
    },
    /** New video or a seek: the next sample starts a fresh keyframe. */
    reset() {
      generation++;
      fresh = true;
      detector.reset();
    },
    /** Takes one sample if the video is playing; skips while the previous one is still encoding. */
    async sample(): Promise<void> {
      const video = deps.video();
      if (busy || !canSample(video, deps.adShowing()) || !video) return;
      busy = true;
      const gen = generation;
      try {
        samples++;
        const time = video.currentTime;
        if (deps.forceCapture?.()) source = "capture";
        if (source === "canvas") await fromCanvas(video, time, gen);
        else await fromCapture(video, time, gen);
      } catch (error) {
        deps.log("frame sample failed", error);
      } finally {
        busy = false;
      }
    },
  };
}
