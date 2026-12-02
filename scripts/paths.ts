import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
/** Gitignored: downloaded films, subtitles, keyframe JPEGs and generated tracks. */
export const MEDIA_DIR = join(REPO_ROOT, "media");

export const videoPath = (id: string) => join(MEDIA_DIR, `${id}.mp4`);
export const subtitlePath = (id: string) => join(MEDIA_DIR, `${id}.en.srt`);
export const keyframeDir = (id: string) => join(MEDIA_DIR, "keyframes", id);
export const trackPath = (id: string, mode: string, ext: "vtt" | "json") =>
  join(MEDIA_DIR, `${id}.${mode}.${ext}`);

/** Where frames of `width` px are cached: media/keyframes/<id>/ (512 px) or …/<id>/w<width>/. */
export const frameCacheDir = (id: string, width: number) =>
  width === 512 ? keyframeDir(id) : join(keyframeDir(id), `w${width}`);

/** `0012.5.jpg` at 512 px (the v4 cache), `0012.50.jpg` at other widths. */
export const frameFileName = (t: number, width: number) =>
  width === 512 ? `${t.toFixed(1).padStart(6, "0")}.jpg` : `${t.toFixed(2).padStart(7, "0")}.jpg`;
