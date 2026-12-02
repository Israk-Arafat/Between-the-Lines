/** ffmpeg helpers for the benchmark, matching batch.ts (2 fps change detection, JPEG q70 frames). */
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  ChangeDetector,
  type KeyframeRef,
  MAX_FRAME_BYTES,
  THUMB_HEIGHT,
  THUMB_WIDTH,
} from "@btl/core";
import ffmpegInstaller from "@ffmpeg-installer/ffmpeg";
import { execa } from "execa";
import sharp from "sharp";
import { parseFfmpegDuration } from "../lib/plan.ts";
import { frameCacheDir, frameFileName } from "../paths.ts";

const FFMPEG = ffmpegInstaller.path;
const SAMPLE_FPS = 2;

export async function probeDuration(video: string): Promise<number> {
  const { stderr } = await execa(FFMPEG, ["-hide_banner", "-i", video], { reject: false });
  return parseFfmpegDuration(stderr);
}

/** Keyframes of `from`–`to` (video seconds) from core's ChangeDetector, as batch.ts finds them. */
export async function detectKeyframes(
  video: string,
  from: number,
  to: number,
): Promise<KeyframeRef[]> {
  const { stdout } = await execa(
    FFMPEG,
    [
      ...["-hide_banner", "-loglevel", "error", "-ss", String(from), "-i", video],
      ...["-t", String(to - from)],
      ...["-vf", `fps=${SAMPLE_FPS},scale=${THUMB_WIDTH}:${THUMB_HEIGHT}:flags=area,format=gray`],
      ...["-f", "rawvideo", "-pix_fmt", "gray", "pipe:1"],
    ],
    { encoding: "buffer", maxBuffer: 256 * 1024 * 1024 },
  );
  const size = THUMB_WIDTH * THUMB_HEIGHT;
  const detector = new ChangeDetector();
  const keyframes: KeyframeRef[] = [];
  for (let i = 0; (i + 1) * size <= stdout.length; i++) {
    const timestamp = Math.round((from + i / SAMPLE_FPS) * 100) / 100;
    const data = stdout.subarray(i * size, (i + 1) * size);
    const event = detector.feed(timestamp, { width: THUMB_WIDTH, height: THUMB_HEIGHT, data });
    if (event) keyframes.push({ timestamp, kind: event.kind, score: event.score });
  }
  return keyframes;
}

/** JPEG of the frame at `t`, `width` px wide, shared with batch.ts's cache in media/keyframes. */
export async function frameJpeg(film: string, video: string, t: number, width: number) {
  const dir = frameCacheDir(film, width);
  const path = join(dir, frameFileName(t, width));
  if (existsSync(path)) return readFile(path);
  await mkdir(dir, { recursive: true });
  const { stdout: png } = await execa(
    FFMPEG,
    [
      ...["-hide_banner", "-loglevel", "error", "-ss", t.toFixed(3), "-i", video],
      ...["-frames:v", "1", "-f", "image2pipe", "-c:v", "png", "pipe:1"],
    ],
    { encoding: "buffer" },
  );
  const resized = sharp(png).resize({ width, withoutEnlargement: true });
  let jpeg = await resized.clone().jpeg({ quality: 70 }).toBuffer();
  if (jpeg.length > MAX_FRAME_BYTES) jpeg = await resized.jpeg({ quality: 50 }).toBuffer();
  await writeFile(path, jpeg);
  return jpeg;
}

export async function frameDataUrl(film: string, video: string, t: number, width: number) {
  return `data:image/jpeg;base64,${(await frameJpeg(film, video, t, width)).toString("base64")}`;
}
