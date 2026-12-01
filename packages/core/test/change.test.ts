import { describe, expect, it } from "vitest";
import {
  ChangeDetector,
  type ChangeKind,
  contrastDiff,
  DEFAULT_CHANGE_OPTIONS,
  dHash,
  findContentRect,
  hamming,
  type KeyframeRef,
  meanAbsDiff,
  selectKeyframesForGap,
  type Thumbnail,
  toThumbnail,
} from "../src/change.ts";

const W = 160;
const H = 90;

/** Builds an RGBA frame whose gray level is `lum(x, y)` (clamped to 0–255). */
function frame(lum: (x: number, y: number) => number, width = W, height = H): Uint8ClampedArray {
  const px = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const v = lum(x, y);
      px[i] = v;
      px[i + 1] = v;
      px[i + 2] = v;
      px[i + 3] = 255;
    }
  }
  return px;
}

const thumb = (lum: (x: number, y: number) => number, width = W, height = H): Thumbnail =>
  toThumbnail(frame(lum, width, height), width, height);

const sceneA = (x: number, y: number) =>
  128 + 90 * Math.sin((x * 2 * Math.PI) / 80) * Math.cos((y * 2 * Math.PI) / 120);

describe("toThumbnail", () => {
  it("produces a 64×36 Rec. 601 luma thumbnail", () => {
    const px = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < px.length; i += 4) px.set([200, 100, 50, 255], i);
    const t = toThumbnail(px, W, H);
    expect(t.width).toBe(64);
    expect(t.height).toBe(36);
    expect(new Set(t.data)).toEqual(new Set([124]));
  });

  it("area-averages instead of point sampling", () => {
    const t = thumb((x) => (x % 2 ? 255 : 0), 128, 72);
    expect(new Set(t.data)).toEqual(new Set([128]));
  });

  it("crops symmetric letterbox bars so they do not dilute the picture", () => {
    const bar = 12;
    const content = (x: number) => (x * 255) / W;
    const boxed = frame((x, y) => (y < bar || y >= H - bar ? 0 : content(x)));
    expect(findContentRect(boxed, W, H)).toEqual({ x: 0, y: bar, width: W, height: H - 2 * bar });
    expect(toThumbnail(boxed, W, H).data).toEqual(thumb(content, W, H - 2 * bar).data);
    expect(toThumbnail(boxed, W, H, { crop: "full" }).data).not.toEqual(
      toThumbnail(boxed, W, H).data,
    );
  });

  it("does not crop black frames or one-sided dark edges", () => {
    expect(
      findContentRect(
        frame(() => 0),
        W,
        H,
      ),
    ).toEqual({ x: 0, y: 0, width: W, height: H });
    const topOnly = frame((_x, y) => (y < 12 ? 0 : 200));
    expect(findContentRect(topOnly, W, H)).toEqual({ x: 0, y: 0, width: W, height: H });
  });

  it("rejects buffers that are too short", () => {
    expect(() => toThumbnail(new Uint8ClampedArray(10), W, H)).toThrow(RangeError);
  });
});

describe("dHash and hamming", () => {
  it("hashes a left-to-right ramp to 0 and its mirror to all ones", () => {
    const ramp = thumb((x) => x);
    const mirrored = thumb((x) => W - x);
    expect(dHash(ramp)).toBe(0n);
    expect(dHash(mirrored)).toBe(0xffff_ffff_ffff_ffffn);
    expect(hamming(dHash(ramp), dHash(mirrored))).toBe(64);
  });

  it("counts differing bits", () => {
    expect(hamming(0b1011n, 0n)).toBe(3);
    expect(hamming(1n << 63n, 1n)).toBe(2);
  });

  it("is stable under a fade", () => {
    expect(hamming(dHash(thumb(sceneA)), dHash(thumb((x, y) => sceneA(x, y) * 0.3)))).toBeLessThan(
      4,
    );
  });
});

describe("meanAbsDiff and contrastDiff", () => {
  it("scores identical frames 0 and black vs white 1", () => {
    expect(meanAbsDiff(thumb(sceneA), thumb(sceneA))).toBe(0);
    expect(
      meanAbsDiff(
        thumb(() => 0),
        thumb(() => 255),
      ),
    ).toBe(1);
  });

  it("ignores brightness and contrast changes of the same picture", () => {
    const a = thumb(sceneA);
    const dimmed = thumb((x, y) => sceneA(x, y) * 0.4);
    expect(meanAbsDiff(a, dimmed)).toBeGreaterThan(0.2);
    expect(contrastDiff(a, dimmed)).toBeLessThan(0.02);
  });

  it("rejects thumbnails of different sizes", () => {
    const small: Thumbnail = { width: 2, height: 1, data: new Uint8Array(2) };
    expect(() => meanAbsDiff(thumb(sceneA), small)).toThrow(RangeError);
  });
});

const sceneB = (x: number, y: number) =>
  128 + 100 * Math.cos((x * 2 * Math.PI) / 53 + 1) * Math.sin((y * 2 * Math.PI) / 37);
const panned = (shift: number) => (x: number, y: number) => sceneA(x + shift, y);

describe("ChangeDetector", () => {
  const a = thumb(sceneA);
  const b = thumb(sceneB);

  it("always keeps the first sample and ignores identical frames", () => {
    const detector = new ChangeDetector();
    expect(detector.feed(0, a)).toMatchObject({ timestamp: 0, kind: "cut", score: 1 });
    for (let t = 0.5; t <= 5; t += 0.5) expect(detector.feed(t, a)).toBeNull();
  });

  it("reports a hard cut", () => {
    const detector = new ChangeDetector();
    detector.feed(0, a);
    detector.feed(0.5, a);
    detector.feed(1, a);
    const event = detector.feed(1.5, b);
    expect(event).toMatchObject({ timestamp: 1.5, kind: "cut" });
    expect(event?.score).toBeGreaterThanOrEqual(1);
    expect(detector.feed(2, b)).toBeNull();
  });

  it("accumulates slow drift against the keyframe and reports it once", () => {
    const detector = new ChangeDetector();
    const steps = Array.from({ length: 12 }, (_, i) => thumb(panned(i * 2)));
    const events = steps.map((t, i) => detector.feed(i * 0.5, t));

    for (let i = 1; i < steps.length; i++) {
      const prev = steps[i - 1] as Thumbnail;
      const cur = steps[i] as Thumbnail;
      expect(contrastDiff(prev, cur)).toBeLessThan(DEFAULT_CHANGE_OPTIONS.drift.mad);
      expect(hamming(dHash(prev), dHash(cur))).toBeLessThan(DEFAULT_CHANGE_OPTIONS.drift.hamming);
    }
    const drifts = events.filter((e) => e !== null).slice(1);
    expect(drifts.length).toBeGreaterThanOrEqual(1);
    expect(drifts.every((e) => e.kind === "drift")).toBe(true);
    // The first drift needs several small steps to build up, then the keyframe moves forward.
    const first = events.findIndex((e, i) => i > 0 && e !== null);
    expect(first).toBeGreaterThan(2);
    expect(events[first + 1]).toBeNull();
  });

  it("does not double-trigger on a fade to black and back in", () => {
    const detector = new ChangeDetector();
    const levels = [1, 0.7, 0.4, 0.15, 0, 0, 0.15, 0.4, 0.7, 1];
    const fade = [
      ...levels.slice(0, 6).map((g) => thumb((x, y) => sceneA(x, y) * g)),
      ...levels.slice(6).map((g) => thumb((x, y) => sceneB(x, y) * g)),
    ];
    const events = fade.map((t, i) => detector.feed(i * 0.5, t)).filter((e) => e !== null);
    expect(events.map((e) => e.kind)).toEqual(["cut", "cut"]);
    expect(events[1]?.timestamp).toBeGreaterThanOrEqual(3);
  });

  it("treats leaving a black first frame as a cut", () => {
    const detector = new ChangeDetector();
    detector.feed(
      0,
      thumb(() => 0),
    );
    expect(
      detector.feed(
        0.5,
        thumb(() => 0),
      ),
    ).toBeNull();
    expect(detector.feed(1, a)).toMatchObject({ kind: "cut", timestamp: 1 });
  });

  it("enforces the minimum interval between keyframes and still reports a delayed cut", () => {
    const detector = new ChangeDetector();
    detector.feed(0, a);
    expect(detector.feed(0.5, b)).toBeNull();
    expect(detector.feed(1, b)).toMatchObject({ kind: "cut", timestamp: 1 });
  });

  it("limits a flicker storm to one keyframe per interval", () => {
    const detector = new ChangeDetector({ minInterval: 1 });
    const times: number[] = [];
    for (let i = 0; i < 40; i++) {
      const event = detector.feed(i * 0.25, i % 2 ? b : a);
      if (event) times.push(event.timestamp);
    }
    for (let i = 1; i < times.length; i++) {
      expect((times[i] as number) - (times[i - 1] as number)).toBeGreaterThanOrEqual(1);
    }
  });

  it("starts over when time jumps backwards (a seek)", () => {
    const detector = new ChangeDetector();
    detector.feed(10, a);
    expect(detector.feed(4, a)).toMatchObject({ timestamp: 4, kind: "cut", score: 1 });
  });
});

describe("selectKeyframesForGap", () => {
  const kf = (timestamp: number, kind: ChangeKind, score: number): KeyframeRef => ({
    timestamp,
    kind,
    score,
  });
  const gap = { start: 20, end: 24 };

  it("returns every keyframe since the last described point, in order, when under the limit", () => {
    const keyframes = [kf(12, "drift", 0.5), kf(3, "cut", 2), kf(25, "cut", 2), kf(15, "cut", 1)];
    expect(selectKeyframesForGap(keyframes, gap, { since: 10 }).map((k) => k.timestamp)).toEqual([
      12, 15,
    ]);
  });

  it("includes keyframes inside the gap but not after it", () => {
    const keyframes = [kf(18, "cut", 1), kf(22, "cut", 1), kf(24.5, "cut", 1)];
    expect(selectKeyframesForGap(keyframes, gap).map((k) => k.timestamp)).toEqual([18, 22]);
  });

  it("prefers cuts and higher scores, keeps the on-screen keyframe and chronological order", () => {
    const keyframes = [
      kf(11, "cut", 1.2),
      kf(12, "drift", 0.9),
      kf(13, "cut", 3),
      kf(14, "drift", 0.4),
      kf(15, "cut", 1.5),
      kf(16, "drift", 0.8),
      kf(19, "drift", 0.4),
    ];
    const picked = selectKeyframesForGap(keyframes, gap, { since: 10 });
    expect(picked.map((k) => k.timestamp)).toEqual([11, 13, 15, 19]);
    expect(selectKeyframesForGap(keyframes, gap, { since: 10, max: 2 })).toEqual([
      kf(13, "cut", 3),
      kf(19, "drift", 0.4),
    ]);
  });

  it("returns nothing when no keyframe is new or max is 0", () => {
    const keyframes = [kf(5, "cut", 1), kf(8, "drift", 0.6)];
    expect(selectKeyframesForGap(keyframes, gap, { since: 8 })).toEqual([]);
    expect(selectKeyframesForGap(keyframes, gap, { max: 0 })).toEqual([]);
  });

  it("passes extra keyframe fields through", () => {
    const keyframes = [{ ...kf(18, "cut", 1), image: "data:image/jpeg;base64,AA==" }];
    expect(selectKeyframesForGap(keyframes, gap)[0]?.image).toBe("data:image/jpeg;base64,AA==");
  });
});
