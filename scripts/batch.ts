/**
 * Offline describer for openly licensed films (plan section 8). Never point this at YouTube.
 *
 *   pnpm --filter @btl/scripts fetch-media                 # once: film + subtitles into media/
 *   pnpm --filter @btl/scripts batch --dry-run             # plan + cost estimate, no Ember calls
 *   pnpm --filter @btl/scripts batch --limit-seconds 120   # describe the first 2 minutes
 *   pnpm --filter @btl/scripts batch --api                 # full film through the deployed API
 *
 *   pnpm --filter @btl/scripts batch all --dry-run --api  # whole library, with a total
 *   pnpm --filter @btl/scripts batch my-clip --video D:\clips\my-clip.mp4 [--subtitles my-clip.srt] --api
 *
 * Flags: [film-id|all] --mode essential|cinematic|learning, --preset quality|standard (default
 * quality), --dry-run, --limit-seconds N, --max-cost USD (default 0.25, per video), --api
 * [local|deployed|URL] (default local `wrangler dev`), --install-id ID (default
 * batch-<film>-<mode>-<prompt>), --video/--subtitles/--title for a video not in films.ts,
 * --concurrency N (videos at once with `all`).
 *
 * Pipeline: ffmpeg samples 2 fps 64×36 gray thumbnails → core's ChangeDetector picks keyframes
 * (exactly as the extension does live) → subtitles (none for a video without speech) → planGaps
 * → long silences split at cuts into narration windows (quality: 3.5–8 s, may talk for 70%) →
 * frames: quality samples 768 px pictures across each cue's speaking span (what is on screen
 * while it is heard) plus lead-up keyframes; standard uses selectKeyframesForGap at 512 px →
 * gaps packed into ordered calls (≤ 8 frames) → POST /v1/describe sequentially so the registry
 * and recent cues carry forward → WebVTT + JSON in media/ (the JSON also records each window's
 * frames for `review`), and the API's track is frozen as complete after a clean full-film run.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  ChangeDetector,
  costUsd,
  countWords,
  type DescribeCue,
  DescribeRequest,
  DescribeResponse,
  type KeyframeRef,
  MAX_FRAME_BYTES,
  mergeRegistry,
  PROMPT_VERSION,
  parseSubtitles,
  planGaps,
  type RegistryEntry,
  selectKeyframesForGap,
  THUMB_HEIGHT,
  THUMB_WIDTH,
  toWebVtt,
  type Usage,
} from "@btl/core";
import ffmpegInstaller from "@ffmpeg-installer/ffmpeg";
import { execa } from "execa";
import pLimit from "p-limit";
import sharp from "sharp";
import { FILMS, type Film, getFilms } from "./films.ts";
import {
  type BatchOptions,
  callKeyframes,
  captionContext,
  estimateCallUsage,
  extendedGaps,
  framesForGap,
  type PlannedGap,
  PRESETS,
  packCalls,
  parseBatchArgs,
  parseFfmpegDuration,
  pushRecentCues,
  spanFramesForGap,
  speakingSpanEnd,
  splitLongGaps,
  worstCaseCallUsd,
} from "./lib/plan.ts";
import { frameCacheDir, frameFileName, subtitlePath, trackPath, videoPath } from "./paths.ts";

const FFMPEG = ffmpegInstaller.path;
/** Same cadence as the live sampler (plan 5.2). */
const SAMPLE_FPS = 2;
const JPEG_QUALITY = 70;
const EXTRACT_CONCURRENCY = 4;
/** Captions this far before the first frame and after the last gap give the model context. */
const CAPTION_LOOKBACK_S = 20;
const CAPTION_LOOKAHEAD_S = 10;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------- media ----------

async function probeDuration(video: string): Promise<number> {
  const { stderr } = await execa(FFMPEG, ["-hide_banner", "-i", video], { reject: false });
  return parseFfmpegDuration(stderr);
}

/** Feeds 64×36 gray thumbnails at 2 fps through core's ChangeDetector. */
async function detectKeyframes(video: string, untilSeconds: number): Promise<KeyframeRef[]> {
  const { stdout } = await execa(
    FFMPEG,
    [
      ...["-hide_banner", "-loglevel", "error", "-i", video, "-t", String(untilSeconds)],
      ...["-vf", `fps=${SAMPLE_FPS},scale=${THUMB_WIDTH}:${THUMB_HEIGHT}:flags=area,format=gray`],
      ...["-f", "rawvideo", "-pix_fmt", "gray", "pipe:1"],
    ],
    { encoding: "buffer", maxBuffer: 512 * 1024 * 1024 },
  );
  const size = THUMB_WIDTH * THUMB_HEIGHT;
  const detector = new ChangeDetector();
  const keyframes: KeyframeRef[] = [];
  for (let i = 0; (i + 1) * size <= stdout.length; i++) {
    const timestamp = i / SAMPLE_FPS;
    const data = stdout.subarray(i * size, (i + 1) * size);
    const event = detector.feed(timestamp, { width: THUMB_WIDTH, height: THUMB_HEIGHT, data });
    if (event) keyframes.push({ timestamp, kind: event.kind, score: event.score });
  }
  return keyframes;
}

/** `width` px JPEG q70 data URL of the frame at `t`, cached under media/keyframes/. */
async function keyframeImage(film: Film, video: string, t: number, width: number) {
  const path = join(frameCacheDir(film.id, width), frameFileName(t, width));
  let jpeg: Buffer;
  if (existsSync(path)) {
    jpeg = await readFile(path);
  } else {
    const { stdout: png } = await execa(
      FFMPEG,
      [
        ...["-hide_banner", "-loglevel", "error", "-ss", t.toFixed(3), "-i", video],
        ...["-frames:v", "1", "-f", "image2pipe", "-c:v", "png", "pipe:1"],
      ],
      { encoding: "buffer" },
    );
    const resized = sharp(png).resize({ width, withoutEnlargement: true });
    jpeg = await resized.clone().jpeg({ quality: JPEG_QUALITY }).toBuffer();
    if (jpeg.length > MAX_FRAME_BYTES) jpeg = await resized.jpeg({ quality: 50 }).toBuffer();
    await writeFile(path, jpeg);
  }
  return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
}

// ---------- API ----------

type CallOutcome =
  | { ok: true; response: DescribeResponse; latencyMs: number }
  | { ok: false; status: number; code: string; fatal: boolean };

async function postDescribe(api: string, body: DescribeRequest): Promise<CallOutcome> {
  for (let attempt = 1; ; attempt++) {
    const t0 = performance.now();
    const res = await fetch(`${api}/v1/describe`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const latencyMs = Math.round(performance.now() - t0);
    const json = (await res.json().catch(() => ({}))) as { error?: { code?: string } };
    if (res.ok) return { ok: true, response: DescribeResponse.parse(json), latencyMs };

    const code = json.error?.code ?? `http_${res.status}`;
    if (code === "rate_limited" && attempt <= 3) {
      const wait = Number(res.headers.get("retry-after") ?? 60);
      console.warn(`  rate limited, waiting ${wait}s`);
      await sleep(wait * 1000);
      continue;
    }
    if (res.status >= 500 && attempt <= 1) {
      console.warn(`  ${code}, retrying once`);
      await sleep(3000);
      continue;
    }
    const fatal = code === "budget_exhausted" || code === "install_quota" || res.status < 500;
    return { ok: false, status: res.status, code, fatal };
  }
}

async function checkApi(api: string): Promise<void> {
  try {
    const res = await fetch(`${api}/health`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  } catch (err) {
    throw new Error(
      `API at ${api} is not reachable (${err instanceof Error ? err.message : err}). ` +
        "Start it with `pnpm --filter @btl/api dev`, or pass --api for the deployed worker.",
    );
  }
}

async function completeTrack(api: string, film: Film, mode: string): Promise<string> {
  const res = await fetch(`${api}/v1/tracks/${film.id}/complete?mode=${mode}`, { method: "POST" });
  return res.ok ? "complete" : `not completed (HTTP ${res.status})`;
}

// ---------- main ----------

const addUsage = (a: Usage, b: Usage): Usage => ({
  inputTokens: a.inputTokens + b.inputTokens,
  cachedTokens: a.cachedTokens + b.cachedTokens,
  outputTokens: a.outputTokens + b.outputTokens,
});

const usd = (n: number) => `$${n.toFixed(5)}`;
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

interface CallPlan {
  planned: PlannedGap[];
  frames: KeyframeRef[];
  captions: string;
}

interface FilmResult {
  id: string;
  minutes: number;
  estimateUsd: number;
  spentUsd: number;
  cues: number;
  status: string;
}

async function main(opts: BatchOptions) {
  const films = opts.video ? [localFilm(opts)] : getFilms(opts.film);
  const limit = pLimit(opts.concurrency);
  const results = await Promise.all(films.map((film) => limit(() => describeFilm(film, opts))));
  if (results.length < 2) return;
  const sum = (pick: (r: FilmResult) => number) => results.reduce((s, r) => s + pick(r), 0);
  console.log(`\nLibrary (${results.length} videos, mode ${opts.mode}, preset ${opts.preset})`);
  for (const r of results) {
    console.log(
      `  ${r.id.padEnd(26)} ${r.minutes.toFixed(1).padStart(5)} min  est ${usd(r.estimateUsd)}` +
        (opts.dryRun ? "" : `  spent ${usd(r.spentUsd)}  cues ${r.cues}  ${r.status}`),
    );
  }
  console.log(
    `  total ${sum((r) => r.minutes).toFixed(1)} min, estimate ${usd(sum((r) => r.estimateUsd))}` +
      (opts.dryRun ? "" : `, spent ${usd(sum((r) => r.spentUsd))}`),
  );
}

/** A video that is not in films.ts, described from `--video` (and `--subtitles`). */
function localFilm(opts: BatchOptions): Film {
  const known = FILMS[opts.film];
  return {
    ...(known ?? {
      id: opts.film,
      title: opts.title ?? opts.film,
      category: "Local video",
      durationSeconds: 0,
      videoUrls: [],
      subtitleUrls: [],
      license: { name: "Unknown", url: "https://example.com/" },
      attribution: opts.title ?? opts.film,
      sourcePage: "https://example.com/",
    }),
    ...(opts.title ? { title: opts.title } : {}),
  };
}

async function describeFilm(film: Film, opts: BatchOptions): Promise<FilmResult> {
  const preset = { ...PRESETS[opts.preset], ...(opts.effort ? { effort: opts.effort } : {}) };
  const video = opts.video ?? videoPath(film.id);
  const subs = opts.video ? opts.subtitles : subtitlePath(film.id);
  const hasSpeech = opts.video ? opts.subtitles !== undefined : film.subtitleUrls.length > 0;
  if (!existsSync(video) || (hasSpeech && (!subs || !existsSync(subs)))) {
    throw new Error(
      opts.video
        ? `Missing ${existsSync(video) ? subs : video}`
        : `Missing media. Run: pnpm --filter @btl/scripts fetch-media ${film.id}`,
    );
  }
  const tag = opts.concurrency > 1 ? `[${film.id}] ` : "";
  const log = (line: string) => console.log(`${tag}${line}`);
  const warn = (line: string) => console.warn(`${tag}${line}`);
  // One install per film, mode and prompt keeps a run inside the API's $0.05/day install quota;
  // a long quality run moves on to `-2`, `-3`… when one install's day is used up.
  const baseInstallId = opts.installId ?? `batch-${film.id}-${opts.mode}-${PROMPT_VERSION}`;
  let installRotation = 1;
  const installId = () =>
    installRotation === 1 ? baseInstallId : `${baseInstallId}-${installRotation}`;

  const started = performance.now();
  const duration = await probeDuration(video);
  const until = Math.min(duration, opts.limitSeconds ?? duration);
  // A video without speech is one long silence, split into narration windows at its cuts.
  const captions = hasSpeech && subs ? parseSubtitles(await readFile(subs, "utf8")) : [];
  const keyframes = await detectKeyframes(video, until);
  const cuts = keyframes.filter((k) => k.kind === "cut").map((k) => k.timestamp);

  const rawGaps = planGaps(captions, { duration });
  const split = splitLongGaps(rawGaps, cuts, preset.split);
  const extended = opts.extended || film.extendedDescription === true;
  const gaps = (extended ? [...split, ...extendedGaps(captions, keyframes, split)] : split)
    .sort((a, b) => a.start - b.start)
    .filter((g) => g.end <= until);
  const extendedCount = extended ? gaps.length - split.filter((g) => g.end <= until).length : 0;
  const planned: PlannedGap[] = [];
  let since = Number.NEGATIVE_INFINITY;
  for (const gap of gaps) {
    if (preset.span) {
      const picked = spanFramesForGap(keyframes, gap, since, preset.span);
      since = speakingSpanEnd(gap, preset.span.slackSeconds);
      if (picked.length > 0 && gap.maxWords > 0) planned.push({ gap, keyframes: picked });
    } else {
      const picked = selectKeyframesForGap(keyframes, gap, { since, max: framesForGap(gap) });
      since = gap.end;
      if (picked.length > 0) planned.push({ gap, keyframes: picked });
    }
  }
  const calls: CallPlan[] = packCalls(planned, preset.pack).map((call) => {
    const frames = callKeyframes(call);
    const first = Math.min(frames[0]?.timestamp ?? 0, call[0]?.gap.start ?? 0);
    const last = call.at(-1)?.gap.end ?? first;
    return {
      planned: call,
      frames,
      captions: captionContext(captions, first - CAPTION_LOOKBACK_S, last + CAPTION_LOOKAHEAD_S),
    };
  });

  const estimate = calls.reduce(
    (sum, c, i) => {
      const u = estimateCallUsage(c.frames.length, c.planned.length, c.captions.length, preset);
      // The first call of a run may find the prefix cache cold.
      const usage = i === 0 ? { ...u, cachedTokens: 0 } : u;
      return { usage: addUsage(sum.usage, usage), cost: sum.cost + costUsd(usage) };
    },
    { usage: { inputTokens: 0, cachedTokens: 0, outputTokens: 0 }, cost: 0 },
  );
  const minutes = until / 60;
  const describedSeconds = planned.reduce((s, p) => s + p.gap.end - p.gap.start, 0);

  log(
    `${film.title} (${film.id}), mode ${opts.mode}, preset ${opts.preset}, ` +
      `${mmss(until)} of ${mmss(duration)}`,
  );
  log(
    [
      hasSpeech ? `captions ${captions.length}` : "no speech",
      `keyframes ${keyframes.length} (${cuts.length} cuts)`,
      `gaps ${rawGaps.filter((g) => g.end <= until).length} → ${gaps.length} after splitting` +
        (extended ? ` (${extendedCount} extended)` : ""),
      `with new keyframes ${planned.length} (${describedSeconds.toFixed(0)} s)`,
      `calls ${calls.length}`,
      `frames sent ${calls.reduce((s, c) => s + c.frames.length, 0)}`,
    ].join(" · "),
  );
  log(
    `estimate ${usd(estimate.cost)} (${usd(estimate.cost / minutes)}/min), ` +
      `in ${estimate.usage.inputTokens} / cached ${estimate.usage.cachedTokens} / ` +
      `out ${estimate.usage.outputTokens} tokens`,
  );

  if (opts.dryRun) {
    for (const [i, c] of calls.slice(0, 5).entries()) {
      const gapList = c.planned
        .map((p) => `${p.gap.id} ${mmss(p.gap.start)}–${mmss(p.gap.end)} ≤${p.gap.maxWords}w`)
        .join(", ");
      log(`  call ${i + 1}: ${c.frames.length} frames; ${gapList}`);
    }
    log("Dry run: no Ember calls made.");
    return {
      id: film.id,
      minutes,
      estimateUsd: estimate.cost,
      spentUsd: 0,
      cues: 0,
      status: "dry run",
    };
  }

  await checkApi(opts.api);
  await mkdir(frameCacheDir(film.id, preset.frameWidth), { recursive: true });
  const limit = pLimit(EXTRACT_CONCURRENCY);
  const times = [...new Set(calls.flatMap((c) => c.frames.map((f) => f.timestamp)))];
  const images = new Map(
    await Promise.all(
      times.map((t) =>
        limit(async () => [t, await keyframeImage(film, video, t, preset.frameWidth)] as const),
      ),
    ),
  );
  log(`extracted ${images.size} keyframe JPEGs; describing via ${opts.api}`);

  let registry: RegistryEntry[] = Object.entries(film.cast ?? {}).map(([key, value]) => ({
    key,
    value,
  }));
  let recentCues: string[] = [];
  let usage: Usage = { inputTokens: 0, cachedTokens: 0, outputTokens: 0 };
  let spent = 0;
  let made = 0;
  let pauses = 0;
  const failures: string[] = [];
  const cues: DescribeCue[] = [];
  let aborted: string | undefined;

  for (const [i, call] of calls.entries()) {
    const worst = worstCaseCallUsd(
      call.frames.length,
      call.planned.length,
      call.captions.length,
      preset,
    );
    if (spent + worst > opts.maxCostUsd) {
      aborted = `next call could exceed --max-cost ${usd(opts.maxCostUsd)} (spent ${usd(spent)})`;
      break;
    }
    const request = () =>
      DescribeRequest.parse({
        videoId: film.id,
        title: film.title,
        mode: opts.mode,
        registry,
        recentCues,
        captions: call.captions,
        gaps: call.planned.map((p) => p.gap),
        frames: call.frames.map((f) => ({ time: f.timestamp, image: images.get(f.timestamp) })),
        ...(preset.effort === "minimal" ? {} : { effort: preset.effort }),
        installId: installId(),
      });
    let body = request();
    let outcome = await postDescribe(opts.api, body);
    while (!outcome.ok && outcome.code === "install_quota" && installRotation < 20) {
      installRotation++;
      warn(`  install quota used up; continuing as ${installId()}`);
      body = request();
      outcome = await postDescribe(opts.api, body);
    }
    made++;
    const span = `${mmss(body.gaps[0]?.start ?? 0)}–${mmss(body.gaps.at(-1)?.end ?? 0)}`;
    if (!outcome.ok) {
      // A failed call may still have been billed; count its typical cost against the cap.
      const u = estimateCallUsage(
        body.frames.length,
        body.gaps.length,
        body.captions.length,
        preset,
      );
      spent += costUsd(u);
      failures.push(`${span}: ${outcome.code}`);
      warn(`call ${i + 1}/${calls.length} ${span} failed: ${outcome.code}`);
      if (outcome.fatal) {
        aborted = `API refused: ${outcome.code}`;
        break;
      }
      continue;
    }

    const { response, latencyMs } = outcome;
    spent += response.costUsd;
    usage = addUsage(usage, response.usage);
    cues.push(...response.cues);
    registry = mergeRegistry(registry, response.registry);
    recentCues = pushRecentCues(
      recentCues,
      response.cues.map((c) => c.text),
    );
    if (response.pause.needed) pauses++;
    log(
      `call ${i + 1}/${calls.length} ${span}: ${body.frames.length} frames, ` +
        `${response.cues.length}/${body.gaps.length} cues, ${usd(response.costUsd)}, ` +
        `${latencyMs} ms (total ${usd(spent)})`,
    );
    for (const cue of response.cues) log(`    ${mmss(cue.start)} ${cue.text}`);
  }

  const gapById = new Map(gaps.map((g) => [g.id, g]));
  const overBudget = cues.filter((c) => countWords(c.text) > (gapById.get(c.gapId)?.maxWords ?? 0));
  const fullRun = opts.limitSeconds === undefined || opts.limitSeconds >= duration;
  const status =
    fullRun && !aborted && failures.length === 0
      ? await completeTrack(opts.api, film, opts.mode)
      : "partial";

  const sorted = cues.slice().sort((a, b) => a.start - b.start);
  const vtt = toWebVtt(
    sorted.map(({ gapId, start, end, text }) => ({ id: gapId, start, end, text })),
  );
  const stats = {
    describedSeconds: until,
    durationSeconds: duration,
    gaps: gaps.length,
    gapsWithKeyframes: planned.length,
    cues: cues.length,
    overBudgetCues: overBudget.length,
    calls: made,
    failedCalls: failures,
    pauseSuggestions: pauses,
    keyframes: keyframes.length,
    framesSent: calls.reduce((s, c) => s + c.frames.length, 0),
    usage,
    costUsd: spent,
    costPerMinuteUsd: spent / minutes,
    wallSeconds: Math.round((performance.now() - started) / 1000),
  };
  const track = {
    videoId: film.id,
    title: film.title,
    mode: opts.mode,
    pipelineVersion: PROMPT_VERSION,
    preset: opts.preset,
    status: status === "complete" ? "complete" : "partial",
    attribution: film.attribution,
    license: film.license,
    api: opts.api,
    generatedAt: new Date().toISOString(),
    stats,
    cues: sorted.map(({ gapId, start, end, text, priority }) => ({
      id: gapId,
      start,
      end,
      text,
      priority,
    })),
    /** Every planned window and the frame times the model saw for it, for review sheets. */
    windows: planned.map(({ gap, keyframes: frames }) => ({
      ...gap,
      frames: frames.map((f) => f.timestamp),
    })),
    frameWidth: preset.frameWidth,
  };
  const outPath = (ext: "vtt" | "json") =>
    opts.out
      ? join(opts.out, `${film.id}.${opts.mode}.${ext}`)
      : trackPath(film.id, opts.mode, ext);
  if (opts.out) await mkdir(opts.out, { recursive: true });
  const vttPath = outPath("vtt");
  await writeFile(vttPath, vtt);
  await writeFile(outPath("json"), `${JSON.stringify(track, null, 2)}\n`);

  log(`${aborted ? `ABORTED: ${aborted}\n` : ""}Summary`);
  log(
    `  gaps ${gaps.length}, with new keyframes ${planned.length}, described ${cues.length}, ` +
      `over word budget ${overBudget.length}`,
  );
  log(`  calls ${made} (${failures.length} failed), pause suggestions ${pauses}`);
  log(
    `  tokens in ${usage.inputTokens} / cached ${usage.cachedTokens} / out ${usage.outputTokens}`,
  );
  log(`  cost ${usd(spent)} = ${usd(spent / minutes)} per minute of video`);
  log(`  track ${status}; wrote ${vttPath} (+ .json)`);
  return {
    id: film.id,
    minutes,
    estimateUsd: estimate.cost,
    spentUsd: spent,
    cues: cues.length,
    status: aborted ? "aborted" : status,
  };
}
main(parseBatchArgs(process.argv.slice(2))).catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
