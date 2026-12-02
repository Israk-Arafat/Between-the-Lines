/**
 * Effort sweep: describes every benchmark clip with every arm, calling Ember directly.
 *
 *   pnpm --filter @btl/scripts bench                       # all arms × clips (skips finished ones)
 *   pnpm --filter @btl/scripts bench --arms q-high --clips one-week --force
 *   pnpm --filter @btl/scripts bench --dry-run             # plans only, no Ember calls
 *
 * Same pipeline as batch.ts (change detection, gap planning and splitting, frame selection, call
 * packing, registry and recent cues carried forward, the API's word-budget retry), restricted to
 * each clip's excerpt. Writes scripts/.cache/bench/runs/<arm>/<film>.json.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { parseArgs } from "node:util";
import {
  buildDescribeBody,
  countWords,
  type DescribeCue,
  DescribeOutput,
  type DescribeRequest,
  enforceWordBudgets,
  type Gap,
  type KeyframeRef,
  mergeRegistry,
  PROMPT_VERSION,
  parseSubtitles,
  planGaps,
  type RegistryEntry,
  selectKeyframesForGap,
} from "@btl/core";
import pLimit from "p-limit";
import { FILMS } from "../films.ts";
import {
  callKeyframes,
  captionContext,
  extendedGaps,
  framesForGap,
  type PlannedGap,
  PRESETS,
  type PresetName,
  packCalls,
  pushRecentCues,
  spanFramesForGap,
  speakingSpanEnd,
  splitLongGaps,
} from "../lib/plan.ts";
import { subtitlePath, videoPath } from "../paths.ts";
import {
  ARMS,
  type BenchArm,
  type BenchClip,
  benchMaxOutputTokens,
  CLIPS,
  runPath,
} from "./config.ts";
import { BudgetError, callEmber, ensureBudget, readLedger } from "./ember.ts";
import { detectKeyframes, frameDataUrl } from "./media.ts";
import type { BenchCall, BenchCue, BenchRun, BenchWindow } from "./types.ts";

const RETRY_WORD_MARGIN = 2;

interface ClipPlan {
  windows: BenchWindow[];
  calls: { planned: PlannedGap[]; frames: KeyframeRef[]; captions: string }[];
}

interface ClipMedia {
  clip: BenchClip;
  video: string;
  captions: ReturnType<typeof parseSubtitles>;
  keyframes: KeyframeRef[];
  duration: number;
}

async function loadClip(clip: BenchClip): Promise<ClipMedia> {
  const film = FILMS[clip.film];
  if (!film) throw new Error(`Unknown film ${clip.film}`);
  const video = videoPath(clip.film);
  const subs = subtitlePath(clip.film);
  const captions =
    film.subtitleUrls.length > 0 && existsSync(subs)
      ? parseSubtitles(await readFile(subs, "utf8"))
      : [];
  const keyframes = await detectKeyframes(video, clip.from, clip.to);
  return { clip, video, captions, keyframes, duration: film.durationSeconds || clip.to + 60 };
}

/** batch.ts's planning, limited to windows fully inside the clip's excerpt. */
export function planClip(media: ClipMedia, presetName: PresetName): ClipPlan {
  const { clip, captions, keyframes } = media;
  const preset = PRESETS[presetName];
  const cuts = keyframes.filter((k) => k.kind === "cut").map((k) => k.timestamp);
  const duration = Math.max(media.duration, clip.to);
  const split = splitLongGaps(planGaps(captions, { duration }), cuts, preset.split);
  const extra = clip.extended ? extendedGaps(captions, keyframes, split) : [];
  const extendedIds = new Set(extra.map((g) => g.id));
  const gaps = [...split, ...extra]
    .filter((g) => g.start >= clip.from && g.end <= clip.to)
    .sort((a, b) => a.start - b.start);

  const planned: PlannedGap[] = [];
  const framesOf = new Map<string, number[]>();
  let since = Number.NEGATIVE_INFINITY;
  for (const gap of gaps) {
    let picked: KeyframeRef[];
    if (preset.span) {
      picked = spanFramesForGap(keyframes, gap, since, preset.span);
      since = speakingSpanEnd(gap, preset.span.slackSeconds);
      if (gap.maxWords === 0) picked = [];
    } else {
      picked = selectKeyframesForGap(keyframes, gap, { since, max: framesForGap(gap) });
      since = gap.end;
    }
    if (picked.length > 0) {
      planned.push({ gap, keyframes: picked });
      framesOf.set(
        gap.id,
        picked.map((k) => k.timestamp),
      );
    }
  }
  const windows: BenchWindow[] = gaps.map((g) => ({
    ...g,
    extended: extendedIds.has(g.id),
    frames: framesOf.get(g.id) ?? [],
    changed: keyframes.some((k) => k.timestamp >= g.start && k.timestamp <= g.end),
  }));
  const calls = packCalls(planned, preset.pack).map((call) => {
    const frames = callKeyframes(call);
    const first = Math.min(frames[0]?.timestamp ?? 0, call[0]?.gap.start ?? 0);
    const last = call.at(-1)?.gap.end ?? first;
    return { planned: call, frames, captions: captionContext(captions, first - 20, last + 10) };
  });
  return { windows, calls };
}

function bodyFor(req: DescribeRequest, arm: BenchArm) {
  const base = buildDescribeBody({
    ...req,
    effort: arm.effort === "high" || arm.effort === "max" ? "medium" : arm.effort,
  });
  return {
    ...base,
    reasoning: { effort: arm.effort },
    max_output_tokens: benchMaxOutputTokens(arm.effort),
  };
}

function parseOutput(text: string): DescribeOutput | null {
  try {
    const parsed = DescribeOutput.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

async function runArm(
  arm: BenchArm,
  media: ClipMedia,
  plan: ClipPlan,
  rep: number,
): Promise<BenchRun> {
  const { clip, video } = media;
  const film = FILMS[clip.film];
  if (!film) throw new Error(`Unknown film ${clip.film}`);
  const preset = PRESETS[arm.preset];
  const windowById = new Map(plan.windows.map((w) => [w.id, w]));
  let registry: RegistryEntry[] = Object.entries(film.cast ?? {}).map(([key, value]) => ({
    key,
    value,
  }));
  let recentCues: string[] = [];
  const calls: BenchCall[] = [];
  const cues: BenchCue[] = [];
  const tag = `[${arm.id} ${clip.film}${rep > 1 ? ` r${rep}` : ""}]`;

  for (const [index, call] of plan.calls.entries()) {
    const frames = await Promise.all(
      call.frames.map(async (f) => ({
        time: f.timestamp,
        image: await frameDataUrl(clip.film, video, f.timestamp, preset.frameWidth),
      })),
    );
    const req: DescribeRequest = {
      videoId: clip.film,
      title: film.title,
      mode: clip.mode,
      registry,
      recentCues,
      captions: call.captions,
      gaps: call.planned.map((p) => p.gap),
      frames,
      installId: "bench-local",
    };
    const attempt = async (r: DescribeRequest, kind: BenchCall["attempt"]) => {
      await ensureBudget(0.006);
      const res = await callEmber("sweep", bodyFor(r, arm), 0.006);
      const output = res.ok ? parseOutput(res.text) : null;
      calls.push({
        index,
        attempt: kind,
        ok: output !== null,
        ...(output ? {} : { error: res.error ?? "invalid_output" }),
        gapIds: r.gaps.map((g) => g.id),
        frames: r.frames.length,
        usage: res.usage,
        reasoningTokens: res.reasoningTokens,
        costUsd: res.costUsd,
        latencyMs: res.latencyMs,
      });
      return output;
    };

    const first = await attempt(req, "initial");
    if (!first) {
      console.warn(`${tag} call ${index + 1} failed: ${calls.at(-1)?.error}`);
      continue;
    }
    const budget = enforceWordBudgets(first, req.gaps);
    let accepted: DescribeCue[] = budget.cues;
    let newRegistry = first.registry;
    if (budget.overBudget.length > 0) {
      const retryGaps = req.gaps.filter((g) => budget.overBudget.includes(g.id));
      const tightened: Gap[] = retryGaps.map((g) => ({
        ...g,
        maxWords: Math.max(1, g.maxWords - RETRY_WORD_MARGIN),
      }));
      const retry = await attempt({ ...req, gaps: tightened }, "retry");
      if (retry) {
        const taken = new Set(accepted.map((c) => c.gapId));
        const extra = enforceWordBudgets(retry, retryGaps).cues.filter((c) => !taken.has(c.gapId));
        accepted = [...accepted, ...extra].sort((a, b) => a.start - b.start);
        newRegistry = [...newRegistry, ...retry.registry];
      }
    }
    registry = mergeRegistry(registry, newRegistry);
    recentCues = pushRecentCues(
      recentCues,
      accepted.map((c) => c.text),
    );
    for (const c of accepted) {
      const w = windowById.get(c.gapId);
      cues.push({
        gapId: c.gapId,
        start: c.start,
        end: c.end,
        text: c.text,
        priority: c.priority,
        words: countWords(c.text),
        maxWords: w?.maxWords ?? 0,
        extended: w?.extended ?? false,
        frames: w?.frames ?? [],
        call: index,
      });
    }
  }
  const costUsd = calls.reduce((s, c) => s + c.costUsd, 0);
  const latencies = calls.map((c) => c.latencyMs).sort((a, b) => a - b);
  console.log(
    `${tag} ${calls.length} calls, ${cues.length} cues, $${costUsd.toFixed(5)}, ` +
      `median ${latencies[Math.floor(latencies.length / 2)] ?? 0} ms`,
  );
  return {
    arm: arm.id,
    film: clip.film,
    rep,
    category: clip.category,
    mode: clip.mode,
    effort: arm.effort,
    frameWidth: preset.frameWidth,
    from: clip.from,
    to: clip.to,
    promptVersion: PROMPT_VERSION,
    gapSeconds: plan.windows.filter((w) => !w.extended).reduce((s, w) => s + w.end - w.start, 0),
    windows: plan.windows,
    calls,
    cues,
    costUsd,
    generatedAt: new Date().toISOString(),
  };
}

async function main() {
  const { values } = parseArgs({
    options: {
      arms: { type: "string" },
      clips: { type: "string" },
      force: { type: "boolean", default: false },
      "dry-run": { type: "boolean", default: false },
      concurrency: { type: "string", default: "5" },
      rep: { type: "string", default: "1" },
    },
  });
  const rep = Math.max(1, Math.floor(Number(values.rep)));
  const pick = <T>(all: readonly T[], key: (t: T) => string, list?: string) =>
    list ? all.filter((t) => list.split(",").includes(key(t))) : all.slice();
  const arms = pick(ARMS, (a) => a.id, values.arms);
  const clips = pick(CLIPS, (c) => c.film, values.clips);

  const medias = await Promise.all(clips.map(loadClip));
  const plans = new Map<string, ClipPlan>();
  for (const media of medias) {
    for (const preset of new Set(arms.map((a) => a.preset))) {
      const plan = planClip(media, preset);
      plans.set(`${media.clip.film}/${preset}`, plan);
      const described = plan.calls.reduce((s, c) => s + c.planned.length, 0);
      console.log(
        `${media.clip.film} (${preset}): ${media.keyframes.length} keyframes, ` +
          `${plan.windows.length} windows (${plan.windows.filter((w) => w.extended).length} extended), ` +
          `${described} with frames, ${plan.calls.length} calls`,
      );
    }
  }
  if (values["dry-run"]) return;

  const limit = pLimit(Number(values.concurrency));
  const jobs = arms.flatMap((arm) =>
    medias
      .filter((media) => !arm.clips || arm.clips.includes(media.clip.film))
      .map((media) =>
        limit(async () => {
          const path = runPath(arm.id, media.clip.film, rep);
          if (existsSync(path) && !values.force) return;
          const plan = plans.get(`${media.clip.film}/${arm.preset}`) as ClipPlan;
          try {
            const run = await runArm(arm, media, plan, rep);
            await mkdir(dirname(path), { recursive: true });
            await writeFile(path, `${JSON.stringify(run, null, 2)}\n`);
          } catch (err) {
            if (err instanceof BudgetError)
              console.error(`[${arm.id} ${media.clip.film}] ${err.message}`);
            else throw err;
          }
        }),
      ),
  );
  await Promise.all(jobs);
  const ledger = await readLedger();
  console.log(`Benchmark spend so far: $${ledger.spentUsd.toFixed(4)} in ${ledger.calls} calls`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
