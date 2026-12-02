// Bundles what the gallery needs from the showcase library into public/, so it works offline from
// the API and from subtitle hosts that some networks block:
//   public/captions/<id>.en.vtt     dialogue captions, converted from each video's SRT
//   public/tracks/<id>.<mode>.json  snapshot of every description track, used if the API is down
//   public/posters/<id>.webp        a small poster frame (only if media/<id>.mp4 is on disk)
// Usage: pnpm --filter @btl/web bundle-library [--force]
// Existing files are kept unless --force; the Tears of Steel captions are never regenerated.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Track } from "@btl/core";
import { fallbackTrackPath, parseLibrary, posterPath, subtitlesToVtt } from "../src/lib/library.ts";

const here = dirname(fileURLToPath(import.meta.url));
const publicDir = join(here, "..", "public");
const mediaDir = join(here, "..", "..", "..", "media");
const force = process.argv.includes("--force");
/** Hand-checked captions that the official (sometimes blocked) SRT should not overwrite. */
const KEEP_CAPTIONS = new Set(["tears-of-steel"]);
/** Poster frame time as a share of the running time, where 25% would be a title card or black. */
const POSTER_AT: Record<string, number> = {
  sintel: 0.08,
  spring: 0.62,
  "steamboat-willie": 0.055,
  "one-week": 0.86,
  "felix-feline-follies": 0.45,
  immigrant: 0.972,
};

const library = parseLibrary(JSON.parse(readFileSync(join(publicDir, "library.json"), "utf8")));

function out(path: string): string {
  const file = join(publicDir, path);
  mkdirSync(dirname(file), { recursive: true });
  return file;
}

function shouldWrite(file: string): boolean {
  return force || !existsSync(file);
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
  return res.text();
}

async function subtitlesFor(id: string, url: string): Promise<string> {
  try {
    return await fetchText(url);
  } catch (error) {
    const local = join(mediaDir, `${id}.en.srt`);
    if (!existsSync(local)) throw error;
    console.warn(`  ${url} failed (${String(error)}); using ${local}`);
    return readFileSync(local, "utf8");
  }
}

function findFfmpeg(): string | null {
  if (process.env.FFMPEG) return process.env.FFMPEG;
  try {
    // The batch scripts already depend on a static ffmpeg build.
    const require = createRequire(join(here, "..", "..", "..", "scripts", "package.json"));
    return (require("@ffmpeg-installer/ffmpeg") as { path: string }).path;
  } catch {
    return null;
  }
}

const ffmpeg = findFfmpeg();

for (const video of library.videos) {
  console.log(video.id);

  if (video.hasDialogue && video.subtitleUrl && !KEEP_CAPTIONS.has(video.id)) {
    const file = out(`captions/${video.id}.en.vtt`);
    if (shouldWrite(file)) {
      writeFileSync(file, subtitlesToVtt(await subtitlesFor(video.id, video.subtitleUrl)));
      console.log(`  wrote ${file}`);
    }
  }

  for (const t of video.tracks) {
    const file = out(fallbackTrackPath(video.id, t.mode));
    if (!shouldWrite(file)) continue;
    const track = Track.parse(JSON.parse(await fetchText(t.trackJsonUrl)));
    if (track.cues.length !== t.cueCount) {
      throw new Error(
        `${video.id} ${t.mode}: API has ${track.cues.length} cues, library says ${t.cueCount}`,
      );
    }
    writeFileSync(file, `${JSON.stringify(track, null, 2)}\n`);
    console.log(`  wrote ${file}`);
  }

  const poster = out(posterPath(video.id));
  const source = join(mediaDir, `${video.id}.mp4`);
  if (shouldWrite(poster) && ffmpeg && existsSync(source)) {
    const at = (POSTER_AT[video.id] ?? 0.25) * video.durationSeconds;
    execFileSync(ffmpeg, [
      ...["-hide_banner", "-loglevel", "error", "-y", "-ss", at.toFixed(2), "-i", source],
      ...[
        "-frames:v",
        "1",
        "-vf",
        "scale=480:270:force_original_aspect_ratio=increase,crop=480:270",
      ],
      ...["-c:v", "libwebp", "-quality", "70", poster],
    ]);
    console.log(`  wrote ${poster}`);
  }
}
