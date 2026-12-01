import { describe, expect, it } from "vitest";
import {
  contrastDiff,
  dHash,
  findContentRect,
  hamming,
  meanAbsDiff,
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
