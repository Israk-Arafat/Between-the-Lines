/**
 * Turns benchmark runs, judge grades and TTS timings into docs/benchmark/results.json, cue-level
 * docs/benchmark/cues.json, SVG charts, and the generated tables in docs/benchmark.md (between the
 * `bench:tables` markers). Free: no Ember calls.
 *
 *   pnpm --filter @btl/scripts bench:report
 */
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { REPO_ROOT } from "../paths.ts";
import { ARMS, BENCH_CACHE, BENCH_DOCS, CLIPS } from "./config.ts";
import { readLedger } from "./ember.ts";
import { loadRuns } from "./judge.ts";
import {
  agreement,
  contentCorrect,
  frameReach,
  gapCoverage,
  percentile,
  spokenSeconds,
  summarizeTiming,
  TIMING_ISSUES,
  type TimingSummary,
  talksOver,
  timingOffset,
  verdictShares,
  wilson,
} from "./metrics.ts";
import { TTS_PATH } from "./tts.ts";
import type { BenchRun, CueGrade, GradeFile, Verdict } from "./types.ts";

export interface ArmSummary {
  arm: string;
  label: string;
  effort: string;
  frameWidth: number;
  minutes: number;
  calls: number;
  failedCalls: number;
  retries: number;
  costUsd: number;
  costPerMinUsd: number;
  tokens: { input: number; cached: number; output: number; reasoning: number };
  latencyMs: { p50: number; p90: number };
  cues: number;
  wordsPerMin: number;
  overBudget: number;
  talkOverEstimated: number;
  talkOverTts: number;
  ttsMeasured: number;
  inGapCues: number;
  coverage: number;
  windowsNarrated: number;
  frameReachAhead: { median: number; p90: number };
  timing: TimingSummary;
  graded: number;
  accuracy: Record<Verdict, number>;
  correctCi: [number, number];
  /** Correct, or partly wrong only in timing (described just before / after it is on screen). */
  contentCorrect: number;
  /** Share of cues the judge flagged as described too early or too late. */
  timingFlagged: number;
  issues: Record<string, number>;
  judgeUsd: number;
}

const round = (n: number, d = 4) => (Number.isFinite(n) ? Math.round(n * 10 ** d) / 10 ** d : null);

async function loadGrades(dir = "grades"): Promise<GradeFile[]> {
  const root = join(BENCH_CACHE, dir);
  if (!existsSync(root)) return [];
  const files: GradeFile[] = [];
  for (const arm of await readdir(root)) {
    for (const f of await readdir(join(root, arm))) {
      files.push(JSON.parse(await readFile(join(root, arm, f), "utf8")) as GradeFile);
    }
  }
  return files;
}

export function summarizeArm(
  armId: string,
  runs: readonly BenchRun[],
  grades: readonly GradeFile[],
  tts: Record<string, number>,
): ArmSummary {
  const arm = ARMS.find((a) => a.id === armId);
  const calls = runs.flatMap((r) => r.calls);
  const cues = runs.flatMap((r) => r.cues);
  const minutes = runs.reduce((s, r) => s + (r.to - r.from) / 60, 0);
  const costUsd = calls.reduce((s, c) => s + c.costUsd, 0);
  const inGap = cues.filter((c) => !c.extended);
  const measured = inGap.filter((c) => tts[c.text] !== undefined);
  const windows = runs.flatMap((r) => r.windows);
  const cov = gapCoverage(windows, cues);
  const gradeList: CueGrade[] = grades.flatMap((g) => g.grades);
  const key = (film: string, rep: number | undefined, gapId: string) =>
    `${film}/${rep ?? 1}/${gapId}`;
  const gradeByKey = new Map(gradeList.map((g) => [key(g.film, g.rep, g.gapId), g]));
  const offsets: number[] = [];
  for (const r of runs) {
    for (const c of r.cues) {
      const g = gradeByKey.get(key(r.film, r.rep, c.gapId));
      if (!g) continue;
      const o = timingOffset(g.evidence, c.start, spokenSeconds(c.text), g.issues);
      if (o !== undefined) offsets.push(o);
    }
  }
  const ahead = inGap.map((c) => frameReach(c.frames, c.start, spokenSeconds(c.text)).ahead);
  const issues: Record<string, number> = {};
  for (const g of gradeList) for (const i of g.issues) issues[i] = (issues[i] ?? 0) + 1;
  const latencies = calls.map((c) => c.latencyMs);
  return {
    arm: armId,
    label: arm?.label ?? armId,
    effort: arm?.effort ?? "?",
    frameWidth: runs[0]?.frameWidth ?? 0,
    minutes,
    calls: calls.length,
    failedCalls: calls.filter((c) => !c.ok).length,
    retries: calls.filter((c) => c.attempt === "retry").length,
    costUsd,
    costPerMinUsd: minutes ? costUsd / minutes : 0,
    tokens: {
      input: calls.reduce((s, c) => s + c.usage.inputTokens, 0),
      cached: calls.reduce((s, c) => s + c.usage.cachedTokens, 0),
      output: calls.reduce((s, c) => s + c.usage.outputTokens, 0),
      reasoning: calls.reduce((s, c) => s + c.reasoningTokens, 0),
    },
    latencyMs: { p50: percentile(latencies, 50), p90: percentile(latencies, 90) },
    cues: cues.length,
    wordsPerMin: minutes ? cues.reduce((s, c) => s + c.words, 0) / minutes : 0,
    overBudget: cues.filter((c) => c.words > c.maxWords).length,
    talkOverEstimated: inGap.filter((c) => talksOver(c)).length,
    talkOverTts: measured.filter((c) => talksOver(c, tts[c.text])).length,
    ttsMeasured: measured.length,
    inGapCues: inGap.length,
    coverage: cov.share,
    windowsNarrated: cov.windowsNarrated,
    frameReachAhead: { median: percentile(ahead, 50), p90: percentile(ahead, 90) },
    timing: summarizeTiming(offsets),
    graded: gradeList.length,
    accuracy: verdictShares(gradeList.map((g) => g.verdict)),
    correctCi: wilson(verdictShares(gradeList.map((g) => g.verdict)).correct, gradeList.length),
    contentCorrect: gradeList.length
      ? gradeList.filter(contentCorrect).length / gradeList.length
      : 0,
    timingFlagged: gradeList.length
      ? gradeList.filter((g) => g.issues.some((i) => TIMING_ISSUES.includes(i))).length /
        gradeList.length
      : 0,
    issues,
    judgeUsd: grades.reduce((s, g) => s + g.costUsd, 0),
  };
}

// ---------- SVG charts ----------

const COLORS: Record<string, string> = {
  "live-minimal-512": "#8250df",
  "q-minimal": "#9a6700",
  "q-low": "#1a7f37",
  "q-medium": "#0969da",
  "q-high": "#cf222e",
  "q-max": "#57606a",
};
const FONT = `font-family="system-ui, -apple-system, Segoe UI, sans-serif"`;

/** "Live", "minimal", "low"… for chart labels. */
const shortLabel = (a: ArmSummary) =>
  a.arm.startsWith("live")
    ? "Live (minimal)"
    : a.label.replace(/^Quality, /, "").replace(/ \(.*\)/, "");

function svg(width: number, height: number, title: string, body: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" ${FONT} font-size="12" role="img">
<title>${title}</title>
<rect width="100%" height="100%" fill="#ffffff"/>
<text x="${width / 2}" y="22" text-anchor="middle" font-size="15" font-weight="600" fill="#1f2328">${title}</text>
${body}
</svg>
`;
}

function accuracyVsCost(arms: ArmSummary[]): string {
  const W = 680;
  const H = 400;
  const L = 70;
  const R = 120;
  const T = 45;
  const B = 55;
  const maxX = Math.max(...arms.map((a) => a.costPerMinUsd)) * 1.15;
  const ys = arms.map((a) => a.correctCi[0] * 100);
  const minY = Math.max(0, Math.floor((Math.min(...ys) - 5) / 10) * 10);
  const x = (v: number) => L + (v / maxX) * (W - L - R);
  const y = (v: number) => H - B - ((v - minY) / (100 - minY)) * (H - T - B);
  let body = "";
  for (let v = minY; v <= 100; v += 10) {
    body += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="#d0d7de"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end" fill="#59636e">${v}%</text>`;
  }
  for (let i = 0; i <= 4; i++) {
    const v = (maxX * i) / 4;
    body += `<text x="${x(v)}" y="${H - B + 18}" text-anchor="middle" fill="#59636e">$${v.toFixed(4)}</text>`;
  }
  body += `<text x="${(L + W - R) / 2}" y="${H - 12}" text-anchor="middle" fill="#1f2328">Ember cost per minute of video (USD)</text>`;
  body += `<text x="18" y="${(T + H - B) / 2}" text-anchor="middle" fill="#1f2328" transform="rotate(-90 18 ${(T + H - B) / 2})">Cues graded correct</text>`;
  for (const a of arms) {
    const cx = x(a.costPerMinUsd);
    const cy = y(a.accuracy.correct * 100);
    const color = COLORS[a.arm] ?? "#57606a";
    body += `<line x1="${cx}" x2="${cx}" y1="${y(a.correctCi[0] * 100)}" y2="${y(a.correctCi[1] * 100)}" stroke="${color}" stroke-width="2" stroke-opacity="0.5"/>`;
    body += `<circle cx="${cx}" cy="${y(a.contentCorrect * 100)}" r="5" fill="none" stroke="${color}" stroke-width="2"/>`;
    body += `<circle cx="${cx}" cy="${cy}" r="7" fill="${color}"/>`;
    body += `<text x="${cx + 11}" y="${cy + 4}" fill="#1f2328">${shortLabel(a)} ${(a.accuracy.correct * 100).toFixed(0)}%</text>`;
  }
  body += `<text x="${(L + W - R) / 2}" y="${T + 4}" text-anchor="middle" fill="#59636e" font-size="11">Filled: graded correct, with 95% interval · Ring: content right (timing-only issues forgiven)</text>`;
  return svg(W, H, "Accuracy vs cost per arm (judge: Ember high)", body);
}

function latencyChart(arms: ArmSummary[]): string {
  const W = 640;
  const H = 360;
  const L = 60;
  const T = 50;
  const B = 70;
  const maxV = Math.max(...arms.map((a) => a.latencyMs.p90)) / 1000;
  const top = Math.ceil(maxV);
  const y = (v: number) => H - B - (v / top) * (H - T - B);
  const slot = (W - L - 20) / arms.length;
  let body = "";
  for (let v = 0; v <= top; v++) {
    body += `<line x1="${L}" x2="${W - 20}" y1="${y(v)}" y2="${y(v)}" stroke="#d0d7de"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end" fill="#59636e">${v} s</text>`;
  }
  arms.forEach((a, i) => {
    const x0 = L + i * slot + slot * 0.15;
    const bw = slot * 0.33;
    const p50 = a.latencyMs.p50 / 1000;
    const p90 = a.latencyMs.p90 / 1000;
    const c = COLORS[a.arm] ?? "#57606a";
    body += `<rect x="${x0}" y="${y(p50)}" width="${bw}" height="${y(0) - y(p50)}" fill="${c}"/>`;
    body += `<rect x="${x0 + bw + 4}" y="${y(p90)}" width="${bw}" height="${y(0) - y(p90)}" fill="${c}" fill-opacity="0.45"/>`;
    body += `<text x="${x0 + bw / 2}" y="${y(p50) - 4}" text-anchor="middle" fill="#1f2328">${p50.toFixed(1)}</text>`;
    body += `<text x="${x0 + bw * 1.5 + 4}" y="${y(p90) - 4}" text-anchor="middle" fill="#1f2328">${p90.toFixed(1)}</text>`;
    body += `<text x="${x0 + bw + 2}" y="${H - B + 18}" text-anchor="middle" fill="#1f2328">${shortLabel(a)}</text>`;
  });
  body += `<text x="${W / 2}" y="${H - 18}" text-anchor="middle" fill="#59636e">Solid: p50 · Faded: p90 · seconds per describe call (≤ 8 frames)</text>`;
  return svg(W, H, "Describe-call latency by reasoning effort", body);
}

function timingChart(arms: ArmSummary[], offsetsByArm: Map<string, number[]>): string {
  const W = 680;
  const rowH = 46;
  const L = 170;
  const R = 30;
  const T = 50;
  const H = T + rowH * arms.length + 60;
  const lim = 8;
  const x = (v: number) => L + ((Math.max(-lim, Math.min(lim, v)) + lim) / (2 * lim)) * (W - L - R);
  let body = "";
  for (let v = -lim; v <= lim; v += 2) {
    body += `<line x1="${x(v)}" x2="${x(v)}" y1="${T - 5}" y2="${T + rowH * arms.length}" stroke="${v === 0 ? "#57606a" : "#d0d7de"}" stroke-dasharray="${Math.abs(v) === 2 ? "4 3" : ""}"/>`;
    body += `<text x="${x(v)}" y="${T + rowH * arms.length + 16}" text-anchor="middle" fill="#59636e">${v > 0 ? "+" : ""}${v}${Math.abs(v) === lim ? "+" : ""}</text>`;
  }
  arms.forEach((a, i) => {
    const cy = T + i * rowH + rowH / 2;
    body += `<text x="${L - 10}" y="${cy + 4}" text-anchor="end" fill="#1f2328">${shortLabel(a)}</text>`;
    const offsets = offsetsByArm.get(a.arm) ?? [];
    offsets.forEach((o, j) => {
      const jitter = ((j * 37) % 17) - 8;
      body += `<circle cx="${x(o)}" cy="${cy + jitter}" r="3" fill="${COLORS[a.arm] ?? "#57606a"}" fill-opacity="0.55"/>`;
    });
  });
  body += `<text x="${(L + W - R) / 2}" y="${H - 22}" text-anchor="middle" fill="#1f2328">Seconds between the cue's speech and the nearest frame showing what it describes</text>`;
  body += `<text x="${(L + W - R) / 2}" y="${H - 6}" text-anchor="middle" fill="#59636e">0 = on screen while spoken · left: described before it appears · right: after it left · dashed: ±2 s</text>`;
  return svg(W, H, "Timing error per cue (judge evidence frames)", body);
}

// ---------- tables ----------

const pct = (n: number) => `${(n * 100).toFixed(0)}%`;
const pct1 = (n: number) => `${(n * 100).toFixed(1)}%`;
const usd = (n: number, d = 5) => `$${n.toFixed(d)}`;
const s1 = (n: number) => (Number.isFinite(n) ? n.toFixed(1) : "–");

function tables(
  arms: ArmSummary[],
  perClip: Map<string, ArmSummary>,
  totals: string,
  maxClips?: { films: readonly string[]; arms: ArmSummary[] },
): string {
  const lines: string[] = [];
  lines.push("### Per arm", "");
  lines.push(
    "| Arm | Cost/min | Cues | Words/min | Correct (95% CI) | Content right¹ | Partly wrong | Invented | Latency p50 / p90 | Talk-over (est. / TTS²) | Over budget | Gap coverage³ | Flagged early/late | > 2 s off (early / late) |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
  );
  for (const a of arms) {
    lines.push(
      `| ${a.label} | ${usd(a.costPerMinUsd)} | ${a.cues} | ${a.wordsPerMin.toFixed(0)} | ${pct(a.accuracy.correct)} (${pct(a.correctCi[0])}–${pct(a.correctCi[1])}) | ${pct(a.contentCorrect)} | ${pct(a.accuracy.partly_wrong)} | ${pct1(a.accuracy.invented)} | ${s1(a.latencyMs.p50 / 1000)} s / ${s1(a.latencyMs.p90 / 1000)} s | ${a.talkOverEstimated} / ${a.talkOverTts} of ${a.inGapCues} | ${a.overBudget} | ${pct(a.coverage)} | ${pct(a.timingFlagged)} | ${pct(a.timing.over)} (${pct(a.timing.early)} / ${pct(a.timing.late)}) |`,
    );
  }
  lines.push(
    "",
    "¹ Correct, or partly wrong only because of timing (described just before it appears or after it left).  ",
    "² Real speech time of every cue with the Windows default SAPI voice at rate 1.0, against its gap (+0.2 s padding). Extended (smart-pause) cues are excluded: the player pauses for them.  ",
    "³ Narrated seconds over gap seconds in which the picture changed; windows may talk for at most 60–70% of their time by design.",
  );
  lines.push("", "### Tokens and calls", "");
  lines.push(
    "| Arm | Calls (retries, failed) | Input | Cached | Output | of which reasoning | Sweep cost | Judge cost |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
  );
  for (const a of arms) {
    lines.push(
      `| ${a.label} | ${a.calls} (${a.retries}, ${a.failedCalls}) | ${a.tokens.input.toLocaleString("en-US")} | ${a.tokens.cached.toLocaleString("en-US")} (${pct(a.tokens.cached / (a.tokens.input || 1))}) | ${a.tokens.output.toLocaleString("en-US")} | ${a.tokens.reasoning.toLocaleString("en-US")} | ${usd(a.costUsd, 4)} | ${usd(a.judgeUsd, 4)} |`,
    );
  }
  lines.push("", "### Per category (correct / invented · cues · cost per minute)", "");
  lines.push(`| Clip | ${arms.map((a) => a.label.replace(/ \(.*\)/, "")).join(" | ")} |`);
  lines.push(`| --- | ${arms.map(() => "---").join(" | ")} |`);
  for (const clip of CLIPS) {
    const cells = arms.map((a) => {
      const s = perClip.get(`${a.arm}/${clip.film}`);
      return s
        ? `${pct(s.accuracy.correct)} / ${pct(s.accuracy.invented)} · ${s.cues} · ${usd(s.costPerMinUsd, 4)}`
        : "–";
    });
    lines.push(
      `| ${clip.category}: _${clip.film}_ ${fmt(clip.from)}–${fmt(clip.to)} | ${cells.join(" | ")} |`,
    );
  }
  if (maxClips) {
    lines.push(
      "",
      `### Diminishing returns: every arm on the ${maxClips.films.length} clips the max arm ran (${maxClips.films.join(", ")})`,
      "",
    );
    lines.push(
      "| Arm | Cost/min | Cues | Correct (95% CI) | Content right | Latency p50 / p90 | Reasoning tokens/call |",
      "| --- | --- | --- | --- | --- | --- | --- |",
    );
    for (const a of maxClips.arms) {
      lines.push(
        `| ${a.label} | ${usd(a.costPerMinUsd)} | ${a.cues} | ${pct(a.accuracy.correct)} (${pct(a.correctCi[0])}–${pct(a.correctCi[1])}) | ${pct(a.contentCorrect)} | ${s1(a.latencyMs.p50 / 1000)} s / ${s1(a.latencyMs.p90 / 1000)} s | ${Math.round(a.tokens.reasoning / (a.calls || 1))} |`,
      );
    }
  }
  lines.push("", totals);
  return lines.join("\n");
}

function fmt(s: number) {
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
}

async function main() {
  const runs = await loadRuns();
  const grades = await loadGrades();
  const tts: Record<string, number> = existsSync(TTS_PATH)
    ? JSON.parse(await readFile(TTS_PATH, "utf8"))
    : {};
  const armIds = ARMS.map((a) => a.id).filter((id) => runs.some((r) => r.arm === id));
  const arms = armIds.map((id) =>
    summarizeArm(
      id,
      runs.filter((r) => r.arm === id),
      grades.filter((g) => g.arm === id),
      tts,
    ),
  );
  const perClip = new Map<string, ArmSummary>();
  for (const id of armIds) {
    for (const clip of CLIPS) {
      const r = runs.filter((x) => x.arm === id && x.film === clip.film);
      if (r.length === 0) continue;
      perClip.set(
        `${id}/${clip.film}`,
        summarizeArm(
          id,
          r,
          grades.filter((g) => g.arm === id && g.film === clip.film),
          tts,
        ),
      );
    }
  }
  const gradeByKey = new Map(
    grades.flatMap((g) => g.grades).map((g) => [`${g.arm}/${g.film}/${g.rep ?? 1}/${g.gapId}`, g]),
  );
  const offsetsByArm = new Map<string, number[]>();
  const cueRows = runs.flatMap((r) =>
    r.cues.map((c) => {
      const g = gradeByKey.get(`${r.arm}/${r.film}/${r.rep ?? 1}/${c.gapId}`);
      const offset = g
        ? timingOffset(g.evidence, c.start, spokenSeconds(c.text), g.issues)
        : undefined;
      if (offset !== undefined) {
        const list = offsetsByArm.get(r.arm) ?? [];
        list.push(offset);
        offsetsByArm.set(r.arm, list);
      }
      return {
        arm: r.arm,
        film: r.film,
        rep: r.rep ?? 1,
        gapId: c.gapId,
        start: c.start,
        end: c.end,
        extended: c.extended,
        words: c.words,
        maxWords: c.maxWords,
        text: c.text,
        ttsSeconds: tts[c.text] ?? null,
        verdict: g?.verdict ?? null,
        issues: g?.issues ?? [],
        evidence: g?.evidence ?? [],
        timingOffset: offset === undefined ? null : round(offset, 2),
        notes: g?.notes ?? null,
      };
    }),
  );

  const maxArm = ARMS.find((a) => a.clips && runs.some((r) => r.arm === a.id));
  const maxClips = maxArm?.clips
    ? {
        films: maxArm.clips,
        arms: armIds.map((id) =>
          summarizeArm(
            id,
            runs.filter((r) => r.arm === id && maxArm.clips?.includes(r.film)),
            grades.filter((g) => g.arm === id && maxArm.clips?.includes(g.film)),
            tts,
          ),
        ),
      }
    : undefined;

  const ledger = await readLedger();
  const key = (g: CueGrade) => `${g.arm}/${g.film}/${g.rep ?? 1}/${g.gapId}`;
  const first = new Map(grades.flatMap((g) => g.grades).map((g) => [key(g), g.verdict]));
  const consistency = agreement(
    (await loadGrades("grades-second")).flatMap((f) =>
      f.grades.flatMap((g) => {
        const a = first.get(key(g));
        return a ? [{ a, b: g.verdict }] : [];
      }),
    ),
  );
  const totals = [
    `Judge consistency (the same cues graded twice): **${pct(consistency.agree)}** agreement, Cohen's κ ${consistency.kappa.toFixed(2)}, n = ${consistency.n}.`,
    "",
    `Benchmark Meta spend (local ledger of direct Ember calls): **${usd(ledger.spentUsd, 4)}** in ${ledger.calls} calls (${Object.entries(
      ledger.byPhase,
    )
      .map(([k, v]) => `${k} ${usd(v, 4)}`)
      .join(", ")}).`,
  ].join("\n");

  await mkdir(BENCH_DOCS, { recursive: true });
  await writeFile(
    join(BENCH_DOCS, "results.json"),
    `${JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        clips: CLIPS,
        arms: arms.map((a) =>
          JSON.parse(JSON.stringify(a, (_k, v) => (typeof v === "number" ? round(v) : v))),
        ),
        perClip: Object.fromEntries(
          [...perClip].map(([k, a]) => [
            k,
            {
              cues: a.cues,
              costPerMinUsd: round(a.costPerMinUsd, 6),
              accuracy: a.accuracy,
              graded: a.graded,
            },
          ]),
        ),
        spend: ledger,
        judgeConsistency: consistency,
      },
      null,
      2,
    )}\n`,
  );
  await writeFile(join(BENCH_DOCS, "cues.json"), `${JSON.stringify(cueRows, null, 1)}\n`);
  const graded = arms.filter((a) => a.graded > 0 && !ARMS.find((x) => x.id === a.arm)?.clips);
  if (graded.length > 0) {
    await writeFile(join(BENCH_DOCS, "accuracy-vs-cost.svg"), accuracyVsCost(graded));
    await writeFile(join(BENCH_DOCS, "timing-error.svg"), timingChart(graded, offsetsByArm));
  }
  await writeFile(join(BENCH_DOCS, "latency.svg"), latencyChart(arms));

  const md = tables(arms, perClip, totals, maxClips);
  const docPath = join(REPO_ROOT, "docs", "benchmark.md");
  const start = "<!-- bench:tables:start -->";
  const end = "<!-- bench:tables:end -->";
  if (existsSync(docPath)) {
    const doc = await readFile(docPath, "utf8");
    const i = doc.indexOf(start);
    const j = doc.indexOf(end);
    if (i >= 0 && j > i) {
      await writeFile(docPath, `${doc.slice(0, i + start.length)}\n\n${md}\n\n${doc.slice(j)}`);
      console.log("Updated tables in docs/benchmark.md");
    }
  }
  console.log(md);
  for (const a of arms)
    console.log(a.arm, JSON.stringify(a.issues), JSON.stringify(a.frameReachAhead));
}

if (process.argv[1]?.endsWith("report.ts")) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
