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
