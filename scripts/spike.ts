/**
 * Day-0 cost spike for Muse Ember (plan section 11, "Mon night").
 *
 * 1. Free: POST /v1/responses/input_tokens to measure image tokens by width, detail and frame count.
 * 2. Paid (under a cent in total): text-only prefix-cache probes, then 4 Responses calls comparing
 *    reasoning effort "minimal" vs "low" on a 4-frame audio-description prompt with structured
 *    output.
 *
 * Frames are CC BY 3.0 stills from Tears of Steel (Blender Foundation, mango.blender.org) via
 * Wikimedia Commons. Run with: pnpm spike
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { costUsd, DescribeOutput } from "@btl/core";
import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import type { ResponseInputContent, ResponseInputItem } from "openai/resources/responses/responses";
import sharp from "sharp";
import { SYSTEM_PROMPT } from "./spike-prompt.ts";

const MODEL = "muse-ember-1.0";
const BASE_URL = "https://api.meta.ai/v1";
const SPEND_CAP_USD = 0.15;
// Run 1 used 400 and every "low" call (and one "minimal" call) hit max_output_tokens because
// reasoning tokens count against it. 1200 leaves room to measure what each effort really needs.
const MAX_OUTPUT_TOKENS = 1200;
const CACHE_KEY = "btl-spike-essential-v1";
const PAUSE_MS = 3000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..");
const cacheDir = join(here, ".cache");
const frameDir = join(cacheDir, "frames");

// Tears of Steel stills on Wikimedia Commons, CC BY 3.0 (c) Blender Foundation | mango.blender.org
const FRAMES = [
  "Tears of Steel frame 00 1c.jpg",
  "Tears of Steel frame 01 2a.jpg",
  "Tears of Steel frame 02 4a.jpg",
  "Tears of Steel frame 03 1a.jpg",
  "Tears of Steel frame 04 2b.jpg",
  "Tears of Steel frame 05 6a.jpg",
  "Tears of Steel frame 07 3f.jpg",
  "Tears of Steel frame 08 4a.jpg",
] as const;

type Detail = "auto" | "low" | "high";

function loadApiKey(): string {
  const envPath = join(repoRoot, ".env");
  if (existsSync(envPath)) process.loadEnvFile(envPath);
  const key = process.env.MODEL_API_KEY?.trim();
  if (!key) {
    console.error("MODEL_API_KEY is missing. Copy .env.example to .env and fill it in.");
    process.exit(1);
  }
  return key;
}

async function downloadFrame(name: string): Promise<Buffer> {
  const path = join(frameDir, name.replaceAll(" ", "_"));
  if (existsSync(path)) return readFile(path);
  const url = `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(name)}?width=1280`;
  const res = await fetch(url, {
    headers: { "User-Agent": "BetweenTheLines-spike/0.1 (hackathon cost spike)" },
  });
  if (!res.ok) throw new Error(`Download failed (${res.status}) for ${name}`);
  const buf = Buffer.from(await res.arrayBuffer());
  await writeFile(path, buf);
  return buf;
}

/** Resize to `width` px wide JPEG q70. `aspect` "16:9" center-crops like a YouTube player. */
async function toDataUrl(
  src: Buffer,
  width: number,
  aspect: "16:9" | "native" = "16:9",
): Promise<{ url: string; bytes: number; height: number }> {
  const img = sharp(src);
  const resized =
    aspect === "16:9"
      ? img.resize({ width, height: Math.round((width * 9) / 16), fit: "cover" })
      : img.resize({ width });
  const { data, info } = await resized.jpeg({ quality: 70 }).toBuffer({ resolveWithObject: true });
  return {
    url: `data:image/jpeg;base64,${data.toString("base64")}`,
    bytes: data.length,
    height: info.height,
  };
}

function imagePart(url: string, detail: Detail = "auto"): ResponseInputContent {
  return { type: "input_image", image_url: url, detail };
}

// ---------- token counting (free) ----------

interface CountRow {
  label: string;
  inputTokens: number | null;
  perImage: number | null;
  note: string;
}

async function countTokens(
  client: OpenAI,
  input: ResponseInputItem[],
): Promise<number | null | string> {
  try {
    const res = await client.responses.inputTokens.count({ model: MODEL, input });
    return res.input_tokens;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

function userMessage(content: ResponseInputContent[]): ResponseInputItem[] {
  return [{ role: "user", content }];
}

async function measureFrameTokens(client: OpenAI, frames: Buffer[]): Promise<CountRow[]> {
  const rows: CountRow[] = [];
  const text: ResponseInputContent = { type: "input_text", text: "Describe the frames." };
  const baseline = await countTokens(client, userMessage([text]));
  if (typeof baseline !== "number") throw new Error(`input_tokens failed: ${baseline}`);
  rows.push({ label: "text only (baseline)", inputTokens: baseline, perImage: null, note: "" });

  const push = async (label: string, images: ResponseInputContent[], note = "") => {
    const n = await countTokens(client, userMessage([text, ...images]));
    if (typeof n === "number") {
      rows.push({
        label,
        inputTokens: n,
        perImage: Math.round((n - baseline) / images.length),
        note,
      });
    } else {
      rows.push({ label, inputTokens: null, perImage: null, note: `error: ${n}` });
    }
  };

  const first = frames[0];
  if (!first) throw new Error("no frames");
  for (const width of [384, 512, 768, 1280]) {
    const { url, bytes, height } = await toDataUrl(first, width);
    await push(`1 frame ${width}x${height}`, [imagePart(url)], `${(bytes / 1024).toFixed(1)} KB`);
  }
  {
    const { url, height } = await toDataUrl(first, 512, "native");
    await push(`1 frame 512x${height} (2.4:1 native)`, [imagePart(url)]);
  }
  for (const detail of ["low", "high"] as const) {
    const { url } = await toDataUrl(first, 512);
    await push(`1 frame 512x288 detail=${detail}`, [imagePart(url, detail)]);
  }
  for (const count of [1, 4, 8]) {
    const urls = await Promise.all(frames.slice(0, count).map((f) => toDataUrl(f, 512)));
    await push(
      `${count} frames 512x288`,
      urls.map((u) => imagePart(u.url)),
    );
  }
  return rows;
}

// ---------- real calls (paid) ----------

interface CallRow {
  label: string;
  effort: "minimal" | "low";
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  latencyMs: number;
  costUsd: number;
  status: string;
  validJson: boolean;
  cues: number;
  overBudget: number;
  output: unknown;
}

const GAPS = [
  { id: "g1", start: 11.2, end: 14.6, maxWords: 7 },
  { id: "g2", start: 19.0, end: 21.4, maxWords: 4 },
  { id: "g3", start: 30.5, end: 36.0, maxWords: 12 },
  { id: "g4", start: 43.8, end: 46.6, maxWords: 6 },
];
const FRAME_TIMES = [11.0, 18.5, 30.0, 43.5];

function describeInput(frameUrls: string[]): ResponseInputItem[] {
  const volatile = JSON.stringify({
    title: "Tears of Steel (Blender Foundation, CC BY 3.0)",
    registry: [],
    recentCues: [],
    nearbyCaptions: [
      { t: 9.4, text: "You're late." },
      { t: 15.0, text: "I had to see it for myself." },
      { t: 37.2, text: "They're coming. Get to the bridge." },
    ],
    gaps: GAPS,
  });
  const content: ResponseInputContent[] = [{ type: "input_text", text: volatile }];
  frameUrls.forEach((url, i) => {
    content.push({ type: "input_text", text: `Keyframe ${i} at t=${FRAME_TIMES[i]}s:` });
    content.push(imagePart(url));
  });
  return [
    { role: "system", content: SYSTEM_PROMPT },
    { role: "user", content },
  ];
}

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

interface CacheProbeRow {
  label: string;
  attempt: number;
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  costUsd: number;
}

/**
 * Sends an identical text-only request `attempts` times, PAUSE_MS apart, to see whether the
 * prefix cache ever hits and whether it needs a minimum prefix size or time to populate.
 */
async function probeCache(
  client: OpenAI,
  label: string,
  system: string,
  attempts: number,
  budget: { spent: number },
): Promise<CacheProbeRow[]> {
  const rows: CacheProbeRow[] = [];
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const res = await client.responses.create({
      model: MODEL,
      reasoning: { effort: "minimal" },
      max_output_tokens: 64,
      store: false,
      prompt_cache_key: `btl-spike-probe-${label}`,
      prompt_cache_retention: "24h",
      input: [
        { role: "system", content: system },
        { role: "user", content: "Reply with the single word: ready." },
      ],
    });
    const usage = {
      inputTokens: res.usage?.input_tokens ?? 0,
      cachedTokens: res.usage?.input_tokens_details?.cached_tokens ?? 0,
      outputTokens: res.usage?.output_tokens ?? 0,
    };
    const cost = costUsd(usage);
    budget.spent += cost;
    rows.push({ label, attempt, ...usage, costUsd: cost });
    await sleep(PAUSE_MS);
  }
  return rows;
}

async function main() {
  const apiKey = loadApiKey();
  const client = new OpenAI({ apiKey, baseURL: BASE_URL });
  await mkdir(frameDir, { recursive: true });

  console.log("Downloading frames (CC BY 3.0, Blender Foundation)...");
  const frames = await Promise.all(FRAMES.map(downloadFrame));

  console.log("\n## Frame token counts (POST /v1/responses/input_tokens, free)\n");
  const countRows = await measureFrameTokens(client, frames);
  console.table(countRows);

  const urlsA = (await Promise.all(frames.slice(0, 4).map((f) => toDataUrl(f, 512)))).map(
    (u) => u.url,
  );
  const urlsB = (await Promise.all(frames.slice(4, 8).map((f) => toDataUrl(f, 512)))).map(
    (u) => u.url,
  );

  const systemOnly = await countTokens(client, [{ role: "system", content: SYSTEM_PROMPT }]);
  const fullPrompt = await countTokens(client, describeInput(urlsA));
  console.log(`\nStable prefix (system + mode): ${systemOnly} tokens`);
  console.log(`Full 4-frame describe prompt: ${fullPrompt} tokens`);
  if (typeof fullPrompt !== "number") throw new Error(`count failed: ${fullPrompt}`);

  const format = zodTextFormat(DescribeOutput, "describe");
  const plan: Array<{ label: string; effort: "minimal" | "low"; urls: string[] }> = [
    { label: "minimal, frames A (cold)", effort: "minimal", urls: urlsA },
    { label: "minimal, frames B (warm prefix)", effort: "minimal", urls: urlsB },
    { label: "low, frames A (warm prefix)", effort: "low", urls: urlsA },
    { label: "low, frames B (warm prefix)", effort: "low", urls: urlsB },
  ];

  console.log("\n## Prefix cache probes (paid, text only)\n");
  const budget = { spent: 0 };
  const longPrefix = [SYSTEM_PROMPT, SYSTEM_PROMPT, SYSTEM_PROMPT].join(
    "\n\n# Reference copy of the guide\n\n",
  );
  const longPrefixTokens = await countTokens(client, [{ role: "system", content: longPrefix }]);
  console.log(`Long probe prefix: ${longPrefixTokens} tokens`);
  const probes = [
    ...(await probeCache(client, "short", SYSTEM_PROMPT, 3, budget)),
    ...(await probeCache(client, "long", longPrefix, 3, budget)),
  ];
  console.table(probes);

  let spent = budget.spent;
  const calls: CallRow[] = [];
  console.log("\n## Responses calls (paid)\n");
  for (const step of plan) {
    const worstCase = costUsd({
      inputTokens: fullPrompt + 200,
      cachedTokens: 0,
      outputTokens: MAX_OUTPUT_TOKENS,
    });
    if (spent + worstCase > SPEND_CAP_USD) {
      console.error(`Aborting: next call could push spend past $${SPEND_CAP_USD}.`);
      break;
    }
    const t0 = performance.now();
    const res = await client.responses.create({
      model: MODEL,
      reasoning: { effort: step.effort },
      text: { format },
      max_output_tokens: MAX_OUTPUT_TOKENS,
      store: false,
      prompt_cache_key: CACHE_KEY,
      prompt_cache_retention: "24h",
      input: describeInput(step.urls),
    });
    const latencyMs = Math.round(performance.now() - t0);
    const u = res.usage;
    const usage = {
      inputTokens: u?.input_tokens ?? 0,
      cachedTokens: u?.input_tokens_details?.cached_tokens ?? 0,
      outputTokens: u?.output_tokens ?? 0,
    };
    const cost = costUsd(usage);
    spent += cost;

    let output: unknown = res.output_text;
    let validJson = false;
    let cues = 0;
    let overBudget = 0;
    try {
      const parsed = DescribeOutput.safeParse(JSON.parse(res.output_text));
      if (parsed.success) {
        validJson = true;
        output = parsed.data;
        cues = parsed.data.cues.length;
        overBudget = parsed.data.cues.filter((c) => {
          const gap = GAPS.find((g) => g.id === c.gapId);
          return gap ? words(c.text) > gap.maxWords : true;
        }).length;
      }
    } catch {
      // leave validJson false; the raw text is recorded
    }

    calls.push({
      label: step.label,
      effort: step.effort,
      ...usage,
      reasoningTokens: u?.output_tokens_details?.reasoning_tokens ?? 0,
      latencyMs,
      costUsd: cost,
      status: res.incomplete_details?.reason
        ? `${res.status} (${res.incomplete_details.reason})`
        : (res.status ?? "unknown"),
      validJson,
      cues,
      overBudget,
      output,
    });
    console.log(`${step.label}: $${cost.toFixed(6)} (running total $${spent.toFixed(6)})`);
    await sleep(PAUSE_MS);
  }

  console.table(
    calls.map(({ output: _o, costUsd: c, ...rest }) => ({ ...rest, costUsd: c.toFixed(6) })),
  );
  for (const c of calls) {
    console.log(`\n### ${c.label}\n${JSON.stringify(c.output, null, 2)}`);
  }
  console.log(`\nTotal spend: $${spent.toFixed(6)}`);

  const out = join(cacheDir, "spike-results.json");
  await writeFile(
    out,
    JSON.stringify(
      {
        ranAt: new Date().toISOString(),
        model: MODEL,
        stablePrefixTokens: systemOnly,
        fullPromptTokens: fullPrompt,
        longPrefixTokens,
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        countRows,
        probes,
        calls,
        spent,
      },
      null,
      2,
    ),
  );
  console.log(`Raw results written to ${out}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
