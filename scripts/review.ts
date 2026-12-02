/**
 * Writes a self-contained HTML review sheet per described video: every narration window, its cue,
 * the keyframes the model saw (as thumbnails, timed against the cue), the previous track's cue at
 * the same moment, and flags for words that are often wrong (vague labels, names, camera talk).
 *
 *   pnpm --filter @btl/scripts review [film-id|all] [--mode essential] [--out DIR] [--before DIR]
 *
 * Reads media/<id>.<mode>.json from a batch run (prompt v5 or later, which records each window's
 * frames) and the cached JPEGs under media/keyframes/. `--before` points at an older copy of the
 * tracks (default media/v4) for the "before" column.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { countWords } from "@btl/core";
import sharp from "sharp";
import { getFilms } from "./films.ts";
import { frameCacheDir, frameFileName, MEDIA_DIR, trackPath } from "./paths.ts";

interface Cue {
  id: string;
  start: number;
  end: number;
  text: string;
  priority?: string;
}

interface Window {
  id: string;
  start: number;
  end: number;
  maxWords: number;
  frames: number[];
}

interface LocalTrack {
  title: string;
  mode: string;
  pipelineVersion: string;
  preset?: string;
  frameWidth?: number;
  stats: { costUsd: number; costPerMinuteUsd: number; durationSeconds: number };
  cues: Cue[];
  windows?: Window[];
}

/** Words that often mark a guess, a vague label, camera language or narrating ahead. */
const SUSPECT =
  /\b(creature|figure|shape|someone|something|person|thing|object|animal|camera|shot|frame|screen|we see|suddenly|appears?|seems?|then|fox|wolf|dog|cat|mouse|rat)\b/gi;

const { values, positionals } = parseArgs({
  args: process.argv.slice(2),
  allowPositionals: true,
  options: {
    mode: { type: "string", default: "essential" },
    out: { type: "string", default: join(MEDIA_DIR, "review") },
    before: { type: "string", default: join(MEDIA_DIR, "v4") },
  },
});

const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);
const clock = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, "0")}`;

function flag(text: string): string {
  let html = esc(text).replace(SUSPECT, (w) => `<mark>${w}</mark>`);
  // Capitalised words mid-sentence are names or places: check them against the picture.
  html = html.replace(/(?<=[a-z,] )([A-Z][a-z]+)/g, '<mark class="name">$1</mark>');
  return html.replace(/^(Text:|Title:|Sign:|Headline:)/, '<mark class="text">$1</mark>');
}

async function thumb(id: string, width: number, t: number): Promise<string | null> {
  const path = join(frameCacheDir(id, width), frameFileName(t, width));
  if (!existsSync(path)) return null;
  const jpeg = await sharp(await readFile(path))
    .resize({ width: 200 })
    .jpeg({ quality: 60 })
    .toBuffer();
  return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
}

async function sheet(id: string, mode: string): Promise<string | null> {
  const path = trackPath(id, mode, "json");
  if (!existsSync(path)) return null;
  const track = JSON.parse(await readFile(path, "utf8")) as LocalTrack;
  if (!track.windows) {
    console.warn(`- ${id} ${mode}: no window data (run the batch with prompt v5 or later)`);
    return null;
  }
  const beforePath = join(values.before, `${id}.${mode}.json`);
  const before: Cue[] = existsSync(beforePath)
    ? (JSON.parse(await readFile(beforePath, "utf8")) as LocalTrack).cues
    : [];
  const width = track.frameWidth ?? 512;
  const cueById = new Map(track.cues.map((c) => [c.id, c]));

  const rows: string[] = [];
  for (const w of track.windows) {
    const cue = cueById.get(w.id);
    const speechEnd = cue ? w.start + countWords(cue.text) / 2.5 : w.start;
    const thumbs = await Promise.all(
      w.frames.map(async (t) => {
        const src = await thumb(id, width, t);
        const rel = t - w.start;
        const late = cue && t > speechEnd + 1 ? " late" : "";
        const label = `${rel >= 0 ? "+" : "−"}${Math.abs(rel).toFixed(1)}s`;
        return `<figure class="${rel < 0 ? "lead" : ""}${late}">${src ? `<img src="${src}" alt="">` : "missing"}<figcaption>${clock(t)} (${label})</figcaption></figure>`;
      }),
    );
    const old = before.filter((c) => c.start < w.end && c.end > w.start).map((c) => c.text);
    rows.push(`<tr class="${cue ? "" : "empty"}">
<td class="t">${clock(w.start)}<br><small>to ${clock(w.end)}<br>${cue ? countWords(cue.text) : 0}/${w.maxWords} w${cue ? `<br>speaks to ${clock(speechEnd)}` : ""}</small></td>
<td class="cue">${cue ? flag(cue.text) : "<em>no cue</em>"}${cue?.priority === "essential" ? ' <span class="p">essential</span>' : ""}</td>
<td class="old">${old.map(esc).join("<br>")}</td>
<td class="frames">${thumbs.join("")}</td></tr>`);
  }
  const s = track.stats;
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>Review: ${esc(track.title)} (${mode})</title>
<style>
body{font:14px/1.4 system-ui,sans-serif;margin:1rem;background:#fafafa;color:#111}
table{border-collapse:collapse;width:100%}td{border-top:1px solid #ddd;padding:6px;vertical-align:top}
.t{white-space:nowrap;font-variant-numeric:tabular-nums;width:7rem}.cue{width:24%;font-size:15px}.old{width:18%;color:#666}
tr.empty .cue{color:#999}figure{display:inline-block;margin:0 4px 4px 0}figure img{width:200px;display:block;border:2px solid #4a4}
figure.lead img{border-color:#999}figure.late img{border-color:#d33}figcaption{font-size:11px;color:#555}
mark{background:#ffe08a}mark.name{background:#ffc2c2}mark.text{background:#bde0ff}.p{font-size:11px;color:#060;border:1px solid #060;border-radius:3px;padding:0 3px}
</style>
<h1>${esc(track.title)}: ${mode}, prompt ${track.pipelineVersion}${track.preset ? `, preset ${track.preset}` : ""}</h1>
<p>${track.cues.length} cues in ${track.windows.length} windows · $${s.costUsd.toFixed(4)} ($${s.costPerMinuteUsd.toFixed(5)}/min) ·
Frames: <b style="color:#4a4">green</b> = on screen while the cue is spoken, grey = lead-up before the window, <b style="color:#d33">red</b> = more than 1 s after the cue ends.
Highlights: <mark>vague or risky word</mark> <mark class="name">name or place</mark> <mark class="text">on-screen text</mark>. "Before" is the previous track's cue in the same window.</p>
<table><thead><tr><th>Time</th><th>Cue (now)</th><th>Before</th><th>What the model saw</th></tr></thead><tbody>
${rows.join("\n")}
</tbody></table></html>`;
}

async function main() {
  await mkdir(values.out, { recursive: true });
  const only = positionals[0];
  const ids = only && only !== "all" ? [only] : getFilms("all").map((f) => f.id);
  for (const id of ids) {
    const html = await sheet(id, values.mode);
    if (!html) continue;
    const file = join(values.out, `${id}.${values.mode}.html`);
    await writeFile(file, html);
    console.log(`✓ ${file}`);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
