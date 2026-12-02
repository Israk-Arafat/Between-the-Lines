/**
 * Accuracy judge: Ember at `high` effort grades every benchmark cue against frames from the video.
 *
 *   pnpm --filter @btl/scripts bench:judge [--arms q-medium] [--force]
 *
 * Each cue is shown with the frames its describer saw plus frames sampled while the cue is spoken
 * (all 768 px, labelled before / during / after the cue). The judge is the same model family as
 * the describer, so this is an automated proxy, calibrated against a human sheet (bench:sheet).
 * Writes scripts/.cache/bench/grades/<arm>/<film>.json.
 */
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { EMBER_MODEL, jsonSchemaTextFormat, parseSubtitles } from "@btl/core";
import pLimit from "p-limit";
import { z } from "zod";
import { FILMS } from "../films.ts";
import { captionContext } from "../lib/plan.ts";
import { subtitlePath, videoPath } from "../paths.ts";
import { BENCH_CACHE, gradePath, JUDGE_EFFORT } from "./config.ts";
import { BudgetError, callEmber, ensureBudget, readLedger } from "./ember.ts";
import { frameDataUrl } from "./media.ts";
import { spokenSeconds } from "./metrics.ts";
import type { BenchCue, BenchRun, CueGrade, GradeFile } from "./types.ts";

export const JUDGE_WIDTH = 768;
const MAX_JUDGE_FRAMES = 8;

export const ISSUES = [
  "invented_object",
  "invented_person_or_creature",
  "wrong_text",
  "wrong_name",
  "wrong_action_or_detail",
  "not_yet_on_screen",
  "already_gone",
  "other",
] as const;

const JudgeOutput = z.object({
  verdict: z.enum(["correct", "partly_wrong", "invented"]),
  issues: z.array(z.enum(ISSUES)),
  evidenceFrames: z.array(z.number().int()),
  notes: z.string(),
});

const JUDGE_FORMAT = jsonSchemaTextFormat(JudgeOutput, "grade");

const JUDGE_PROMPT = `You check audio descriptions written for blind viewers against the video frames they describe. You are strict and literal: only what you can see in the frames counts.

You get one description cue, the time it is spoken, the video's title, any known character names, and nearby dialogue. Then frames from the video, each labelled with its time and whether it is before the cue starts, while the cue is spoken, or after the cue ends.

Grade the cue:
- "correct": every claim (people, creatures, objects, actions, places, colours, counts, on-screen text, names) is visible in the frames while the cue is spoken or just before it. Simplification and omission are fine; neutral wording ("a man", "a creature") is fine.
- "partly_wrong": the main subject is right but at least one claim is wrong or unsupported: a wrong detail, colour, count or action; on-screen text misread or not legible; a name that is neither in the known names nor shown on screen; or something that only appears in frames after the cue ends (described too early).
- "invented": the main subject of the cue (a person, creature, object, action or text) is not visible in any frame.

issues: every problem that applies (empty when correct). Use "not_yet_on_screen" when the described thing appears only after the cue ends, "already_gone" when it is only in frames well before the cue starts and not while it is spoken.
evidenceFrames: indices of the frames that show what the cue describes (empty if none).
notes: one short sentence explaining the verdict; quote the wrong words.`;

function label(t: number, start: number, end: number) {
  if (t < start - 0.05) return `${(start - t).toFixed(1)}s before the cue starts`;
  if (t > end + 0.05) return `${(t - end).toFixed(1)}s after the cue ends`;
  return "while the cue is spoken";
}

/** The describer's frames plus frames across the cue's speech, at most 8, in time order. */
export function judgeFrameTimes(cue: Pick<BenchCue, "start" | "text" | "frames">): number[] {
  const spoken = spokenSeconds(cue.text);
  const during = [cue.start + 0.3, cue.start + spoken / 2, cue.start + spoken].map(
    (t) => Math.round(t * 100) / 100,
  );
  const times: number[] = [];
  for (const t of [...during, ...cue.frames].sort((a, b) => a - b)) {
    if (!times.some((x) => Math.abs(x - t) < 0.4)) times.push(t);
  }
  if (times.length <= MAX_JUDGE_FRAMES) return times;
  // Keep the speech frames, then the describer's frames nearest the cue.
  const keep = new Set(times.filter((t) => during.some((d) => Math.abs(d - t) < 0.4)));
  for (const t of times.slice().sort((a, b) => Math.abs(a - cue.start) - Math.abs(b - cue.start))) {
    if (keep.size >= MAX_JUDGE_FRAMES) break;
    keep.add(t);
  }
  return [...keep].sort((a, b) => a - b);
}

async function gradeCue(run: BenchRun, cue: BenchCue, captions: string, phase: string) {
  const film = FILMS[run.film];
  const video = videoPath(run.film);
  const times = judgeFrameTimes(cue);
  const end = cue.start + spokenSeconds(cue.text);
  const cast = Object.values(film?.cast ?? {});
  const content: unknown[] = [
    {
      type: "input_text",
      text: [
        `Video title: ${JSON.stringify(film?.title ?? run.film)}`,
        `Known character names: ${cast.length ? cast.join("; ") : "none"}`,
        `Nearby dialogue: ${JSON.stringify(captions)}`,
        `Cue (spoken from ${cue.start.toFixed(2)}s to about ${end.toFixed(2)}s): ${JSON.stringify(cue.text)}`,
        `Frames follow: ${times.length}, numbered from 0.`,
      ].join("\n\n"),
    },
  ];
  for (const [i, t] of times.entries()) {
    content.push({
      type: "input_text",
      text: `Frame ${i} at ${t.toFixed(2)}s, ${label(t, cue.start, end)}:`,
    });
    content.push({
      type: "input_image",
      image_url: await frameDataUrl(run.film, video, t, JUDGE_WIDTH),
      detail: "auto",
    });
  }
  await ensureBudget(0.006);
  const res = await callEmber(
    phase,
    {
      model: EMBER_MODEL,
      reasoning: { effort: JUDGE_EFFORT },
      max_output_tokens: 8_000,
      store: false,
      prompt_cache_key: "btl-bench-judge-v1",
      text: { format: JUDGE_FORMAT },
      input: [
        { role: "system", content: JUDGE_PROMPT },
        { role: "user", content },
      ],
    },
    0.006,
  );
  let parsed: z.infer<typeof JudgeOutput> | null = null;
  try {
    const p = JudgeOutput.safeParse(JSON.parse(res.text));
    parsed = p.success ? p.data : null;
  } catch {
    parsed = null;
  }
  const grade: CueGrade | null = parsed
    ? {
        arm: run.arm,
        film: run.film,
        rep: run.rep ?? 1,
        gapId: cue.gapId,
        verdict: parsed.verdict,
        issues: parsed.issues,
        evidence: parsed.evidenceFrames
          .filter((i) => i >= 0 && i < times.length)
          .map((i) => times[i] as number),
        frames: times,
        notes: parsed.notes,
      }
    : null;
  return {
    grade,
    call: {
      latencyMs: res.latencyMs,
      usage: res.usage,
      reasoningTokens: res.reasoningTokens,
      costUsd: res.costUsd,
    },
  };
}

export async function loadRuns(arms?: string[]): Promise<BenchRun[]> {
  const root = join(BENCH_CACHE, "runs");
  if (!existsSync(root)) return [];
  const runs: BenchRun[] = [];
  for (const arm of await readdir(root)) {
    if (arms && !arms.includes(arm)) continue;
    for (const file of await readdir(join(root, arm))) {
      runs.push(JSON.parse(await readFile(join(root, arm, file), "utf8")) as BenchRun);
    }
  }
  return runs;
}

async function main() {
  const { values } = parseArgs({
    options: {
      arms: { type: "string" },
      clips: { type: "string" },
      /** A second judge pass over the same cues goes to grades-<tag>/ (judge consistency). */
      tag: { type: "string" },
      force: { type: "boolean", default: false },
      concurrency: { type: "string", default: "8" },
    },
  });
  const clips = values.clips?.split(",");
  const runs = (await loadRuns(values.arms?.split(","))).filter(
    (r) => !clips || clips.includes(r.film),
  );
  const phase = values.tag ? `judge-${values.tag}` : "judge";
  const limit = pLimit(Number(values.concurrency));
  await Promise.all(
    runs.map(async (run) => {
      const path = gradePath(run.arm, run.film, run.rep ?? 1, values.tag);
      if (existsSync(path) && !values.force) return;
      const subs = subtitlePath(run.film);
      const captionCues =
        (FILMS[run.film]?.subtitleUrls.length ?? 0) > 0 && existsSync(subs)
          ? parseSubtitles(await readFile(subs, "utf8"))
          : [];
      const file: GradeFile = {
        arm: run.arm,
        film: run.film,
        rep: run.rep ?? 1,
        grades: [],
        costUsd: 0,
        calls: [],
      };
      let stopped = false;
      await Promise.all(
        run.cues.map((cue) =>
          limit(async () => {
            if (stopped) return;
            try {
              const captions = captionContext(captionCues, cue.start - 20, cue.end + 5);
              const { grade, call } = await gradeCue(run, cue, captions, phase);
              file.calls.push(call);
              file.costUsd += call.costUsd;
              if (grade) file.grades.push(grade);
              else console.warn(`[${run.arm} ${run.film}] ${cue.gapId}: no valid grade`);
            } catch (err) {
              if (!(err instanceof BudgetError)) throw err;
              stopped = true;
              console.error(err.message);
            }
          }),
        ),
      );
      file.grades.sort((a, b) => a.gapId.localeCompare(b.gapId, "en", { numeric: true }));
      const shares = (v: string) => file.grades.filter((g) => g.verdict === v).length;
      console.log(
        `[${run.arm} ${run.film}] ${file.grades.length}/${run.cues.length} graded: ` +
          `${shares("correct")} correct, ${shares("partly_wrong")} partly, ` +
          `${shares("invented")} invented, $${file.costUsd.toFixed(4)}`,
      );
      if (stopped) return;
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, `${JSON.stringify(file, null, 2)}\n`);
    }),
  );
  const ledger = await readLedger();
  console.log(`Benchmark spend so far: $${ledger.spentUsd.toFixed(4)} in ${ledger.calls} calls`);
}

if (process.argv[1]?.endsWith("judge.ts")) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
