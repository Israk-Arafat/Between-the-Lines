/**
 * Builds a self-contained HTML sheet for rating a random sample of cues by hand, to calibrate the
 * Ember judge. Frames are embedded; ratings autosave in the browser and export as JSON for
 * `bench:agree`.
 *
 *   pnpm --filter @btl/scripts bench:sheet --out C:\path\human-rating-sheet.html [--arm q-medium] [--n 50]
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import sharp from "sharp";
import { videoPath } from "../paths.ts";
import { BENCH_CACHE } from "./config.ts";
import { JUDGE_WIDTH, judgeFrameTimes, loadRuns } from "./judge.ts";
import { frameJpeg } from "./media.ts";
import { spokenSeconds } from "./metrics.ts";
import type { BenchCue, BenchRun, CueGrade, GradeFile } from "./types.ts";

/** Deterministic shuffle (mulberry32), so the same seed gives the same sample. */
export function seededSample<T>(items: readonly T[], n: number, seed: number): T[] {
  let a = seed >>> 0;
  const rand = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [copy[i], copy[j]] = [copy[j] as T, copy[i] as T];
  }
  return copy.slice(0, n);
}

const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);
const clock = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;

async function main() {
  const { values } = parseArgs({
    options: {
      out: { type: "string" },
      arm: { type: "string", default: "q-medium" },
      n: { type: "string", default: "50" },
      seed: { type: "string", default: "20261202" },
    },
  });
  if (!values.out) throw new Error("--out <file.html> is required");
  const runs = (await loadRuns([values.arm])).filter((r) => (r.rep ?? 1) === 1);
  const grades = new Map<string, CueGrade>();
  for (const r of runs) {
    const file = JSON.parse(
      await readFile(join(BENCH_CACHE, "grades", r.arm, `${r.film}.json`), "utf8"),
    ) as GradeFile;
    for (const g of file.grades) grades.set(`${g.film}/${g.gapId}`, g);
  }
  const all = runs.flatMap((run) => run.cues.map((cue) => ({ run, cue })));
  const sample = seededSample(all, Number(values.n), Number(values.seed)).sort(
    (a, b) => a.run.film.localeCompare(b.run.film) || a.cue.start - b.cue.start,
  );

  const items: string[] = [];
  for (const [i, { run, cue }] of sample.entries()) items.push(await item(i, run, cue, grades));

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Between the Lines: human rating sheet (${esc(values.arm)})</title>
<style>
body{font:15px/1.45 system-ui,-apple-system,Segoe UI,sans-serif;margin:0 auto;max-width:1100px;padding:16px 20px 80px;color:#1f2328}
h1{font-size:22px}.cue{border:1px solid #d0d7de;border-radius:8px;padding:12px 14px;margin:14px 0}
.text{font-size:18px;font-weight:600;margin:4px 0 8px}.meta{color:#59636e;font-size:13px}
.frames{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}.frames figure{margin:0;width:250px}
.frames img{width:250px;border-radius:4px;display:block}.frames figcaption{font-size:12px;color:#59636e}
figure.during figcaption{color:#1a7f37;font-weight:600}figure.after figcaption{color:#cf222e}
fieldset{border:none;padding:0;margin:6px 0;display:flex;gap:18px;flex-wrap:wrap}label{cursor:pointer}
.judge{display:none;background:#f6f8fa;padding:6px 10px;border-radius:6px;font-size:13px;margin-top:6px}
body.show-judge .judge{display:block}textarea{width:100%;min-height:34px;font:inherit;font-size:13px}
.bar{position:fixed;bottom:0;left:0;right:0;background:#fff;border-top:1px solid #d0d7de;padding:10px 20px;display:flex;gap:16px;align-items:center}
button{font:inherit;padding:6px 14px;border-radius:6px;border:1px solid #1f883d;background:#1f883d;color:#fff;cursor:pointer}
</style></head><body>
<h1>Rate ${sample.length} audio-description cues (${esc(values.arm)})</h1>
<p>For each cue, look at the frames (green = shown while the cue is spoken; red = after it ends) and choose:
<b>correct</b> (everything said is visible while spoken or just before),
<b>partly wrong</b> (main subject right, but a detail, text, name or timing is wrong),
<b>invented</b> (the main subject is not in any frame). Ratings save in this browser; press <b>Export JSON</b> when done and give the file to <code>pnpm --filter @btl/scripts bench:agree --human &lt;file&gt;</code>.
Rate before revealing the judge, to avoid anchoring.</p>
${items.join("\n")}
<div class="bar"><span id="progress"></span>
<label><input type="checkbox" id="showJudge"> Show judge verdicts</label>
<button id="export">Export JSON</button></div>
<script>
const KEY = "btl-rating-${esc(values.arm)}-${values.seed}";
const saved = JSON.parse(localStorage.getItem(KEY) || "{}");
const cues = [...document.querySelectorAll(".cue")];
function update(){
  const done = cues.filter(c => c.querySelector("input[type=radio]:checked")).length;
  document.getElementById("progress").textContent = done + " / " + cues.length + " rated";
}
for (const c of cues) {
  const id = c.dataset.id, s = saved[id] || {};
  if (s.human) c.querySelector('input[value="' + s.human + '"]').checked = true;
  c.querySelector("textarea").value = s.notes || "";
  c.addEventListener("change", save); c.addEventListener("input", save);
}
function save(){
  const out = {};
  for (const c of cues) {
    const r = c.querySelector("input[type=radio]:checked");
    out[c.dataset.id] = { human: r ? r.value : null, notes: c.querySelector("textarea").value };
  }
  localStorage.setItem(KEY, JSON.stringify(out)); update();
}
document.getElementById("showJudge").addEventListener("change", e => document.body.classList.toggle("show-judge", e.target.checked));
document.getElementById("export").addEventListener("click", () => {
  const ratings = cues.map(c => {
    const r = c.querySelector("input[type=radio]:checked");
    return { arm: c.dataset.arm, film: c.dataset.film, gapId: c.dataset.gap, text: c.dataset.text,
      judge: c.dataset.judge, human: r ? r.value : null, notes: c.querySelector("textarea").value };
  });
  const blob = new Blob([JSON.stringify({ arm: "${esc(values.arm)}", seed: ${Number(values.seed)}, exportedAt: new Date().toISOString(), ratings }, null, 2)], { type: "application/json" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "human-ratings-${esc(values.arm)}.json"; a.click();
});
update();
</script></body></html>
`;
  await writeFile(values.out, html);
  console.log(
    `Wrote ${sample.length} cues to ${values.out} (${(html.length / 1e6).toFixed(1)} MB)`,
  );
}

async function item(i: number, run: BenchRun, cue: BenchCue, grades: Map<string, CueGrade>) {
  const g = grades.get(`${run.film}/${cue.gapId}`);
  const times = g?.frames.length ? g.frames : judgeFrameTimes(cue);
  const end = cue.start + spokenSeconds(cue.text);
  const figs: string[] = [];
  for (const t of times) {
    const jpeg = await frameJpeg(run.film, videoPath(run.film), t, JUDGE_WIDTH);
    const thumb = await sharp(jpeg).resize({ width: 500 }).jpeg({ quality: 68 }).toBuffer();
    const cls = t < cue.start - 0.05 ? "before" : t > end + 0.05 ? "after" : "during";
    const rel =
      cls === "before"
        ? `${(cue.start - t).toFixed(1)} s before`
        : cls === "after"
          ? `${(t - end).toFixed(1)} s after it ends`
          : "while spoken";
    figs.push(
      `<figure class="${cls}"><img alt="" src="data:image/jpeg;base64,${thumb.toString("base64")}"><figcaption>${clock(t)} · ${rel}</figcaption></figure>`,
    );
  }
  const id = `${run.film}/${cue.gapId}`;
  return `<section class="cue" data-id="${esc(id)}" data-arm="${esc(run.arm)}" data-film="${esc(run.film)}" data-gap="${esc(cue.gapId)}" data-judge="${esc(g?.verdict ?? "")}" data-text="${esc(cue.text)}">
<div class="meta">#${i + 1} · ${esc(run.film)} (${esc(run.category)}) · spoken ${clock(cue.start)}–${clock(end)} in a ${(cue.end - cue.start).toFixed(1)} s window</div>
<div class="text">“${esc(cue.text)}”</div>
<div class="frames">${figs.join("")}</div>
<fieldset><label><input type="radio" name="r${i}" value="correct"> correct</label>
<label><input type="radio" name="r${i}" value="partly_wrong"> partly wrong</label>
<label><input type="radio" name="r${i}" value="invented"> invented</label></fieldset>
<textarea placeholder="Notes (optional)"></textarea>
<div class="judge">Judge: <b>${esc(g?.verdict ?? "not graded")}</b>${g?.issues.length ? ` (${esc(g.issues.join(", "))})` : ""} · ${esc(g?.notes ?? "")}</div>
</section>`;
}

if (process.argv[1]?.endsWith("sheet.ts")) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
