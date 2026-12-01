/**
 * Downloads an openly licensed film and its English subtitles into the gitignored `media/` folder.
 *
 *   pnpm --filter @btl/scripts fetch-media [film-id|all]   # default: tears-of-steel
 *
 * Files: media/<id>.mp4, media/<id>.en.srt (none for videos without speech). Existing files are
 * kept. Corporate web filters can
 * answer with an HTML block page instead of an error, so responses are sanity-checked and the
 * next mirror is tried.
 */
import { createWriteStream, existsSync } from "node:fs";
import { mkdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import { type Film, getFilms } from "./films.ts";
import { MEDIA_DIR, subtitlePath, videoPath } from "./paths.ts";

const USER_AGENT = "BetweenTheLines-batch/0.1 (+https://github.com/Israk-Arafat/Between-the-Lines)";

async function download(urls: string[], dest: string, kind: "video" | "subtitles") {
  if (existsSync(dest) && (await stat(dest)).size > 0) {
    console.log(`✓ ${dest} already exists`);
    return;
  }
  const errors: string[] = [];
  for (const url of urls) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      const type = res.headers.get("content-type") ?? "";
      if (type.includes("text/html")) throw new Error("got an HTML page (blocked or moved)");

      if (kind === "subtitles") {
        const text = await res.text();
        if (!text.includes("-->")) throw new Error("not a subtitle file");
        await writeFile(dest, text);
      } else {
        const total = Number(res.headers.get("content-length") ?? 0);
        const tmp = `${dest}.part`;
        console.log(`↓ ${url} (${(total / 1e6).toFixed(0)} MB)`);
        await pipeline(Readable.fromWeb(res.body as WebReadableStream), createWriteStream(tmp));
        const size = (await stat(tmp)).size;
        if (total && size !== total) {
          await rm(tmp, { force: true });
          throw new Error(`incomplete download (${size} of ${total} bytes)`);
        }
        await rename(tmp, dest);
      }
      console.log(`✓ ${dest} from ${url}`);
      return;
    } catch (err) {
      errors.push(`${url}: ${err instanceof Error ? err.message : err}`);
    }
  }
  throw new Error(`Could not download ${kind}:\n  ${errors.join("\n  ")}`);
}

export async function fetchMedia(film: Film): Promise<void> {
  await mkdir(MEDIA_DIR, { recursive: true });
  if (film.subtitleUrls.length > 0) {
    await download(film.subtitleUrls, subtitlePath(film.id), "subtitles");
  } else {
    console.log(`- ${film.id} has no speech, so no subtitles`);
  }
  await download(film.videoUrls, videoPath(film.id), "video");
  console.log(`\nCredit: ${film.attribution}\nLicence: ${film.license.name} ${film.license.url}`);
}

async function fetchAll(films: Film[]): Promise<void> {
  for (const film of films) await fetchMedia(film);
}

fetchAll(getFilms(process.argv[2] ?? "tears-of-steel")).catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
