/**
 * Calls Muse Ember directly (not through the Worker), so benchmark runs never write served tracks.
 * Every billed call is added to a local ledger; direct calls do not show in the API's /v1/budget.
 */
import { existsSync } from "node:fs";
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { costUsd, toUsage, type Usage } from "@btl/core";
import OpenAI from "openai";
import { REPO_ROOT } from "../paths.ts";
import { BENCH_CAP_USD, LEDGER, LEDGER_LINES } from "./config.ts";

export interface CallResult {
  ok: boolean;
  error?: string;
  text: string;
  usage: Usage;
  reasoningTokens: number;
  costUsd: number;
  latencyMs: number;
}

let client: OpenAI | undefined;

function ember(): OpenAI {
  if (client) return client;
  const envPath = join(REPO_ROOT, ".env");
  if (existsSync(envPath)) process.loadEnvFile(envPath);
  const apiKey = process.env.MODEL_API_KEY?.trim();
  if (!apiKey) throw new Error("MODEL_API_KEY is missing from .env");
  client = new OpenAI({
    apiKey,
    baseURL: "https://api.meta.ai/v1",
    timeout: 120_000,
    maxRetries: 2,
  });
  return client;
}

interface Ledger {
  spentUsd: number;
  calls: number;
  byPhase: Record<string, number>;
}

interface LedgerLine {
  phase: string;
  usd: number;
  calls?: number;
}

/**
 * Append-only JSONL, so several bench processes can charge it at once. A legacy ledger.json
 * (whole-file rewrites) is carried over as one line the first time.
 */
export async function readLedger(): Promise<Ledger> {
  await mkdir(dirname(LEDGER_LINES), { recursive: true });
  if (!existsSync(LEDGER_LINES) && existsSync(LEDGER)) {
    const legacy = JSON.parse(await readFile(LEDGER, "utf8")) as Ledger;
    const lines = Object.entries(legacy.byPhase).map(
      ([phase, usd], i): LedgerLine => ({ phase, usd, calls: i === 0 ? legacy.calls : 0 }),
    );
    await writeFile(LEDGER_LINES, lines.map((l) => `${JSON.stringify(l)}\n`).join(""));
  }
  const ledger: Ledger = { spentUsd: 0, calls: 0, byPhase: {} };
  if (!existsSync(LEDGER_LINES)) return ledger;
  for (const raw of (await readFile(LEDGER_LINES, "utf8")).split("\n")) {
    if (!raw.trim()) continue;
    const line = JSON.parse(raw) as LedgerLine;
    ledger.spentUsd += line.usd;
    ledger.calls += line.calls ?? 1;
    ledger.byPhase[line.phase] = (ledger.byPhase[line.phase] ?? 0) + line.usd;
  }
  return ledger;
}

export class BudgetError extends Error {}

/** Spend not yet settled by calls in flight in this process. */
let reservedUsd = 0;

/** Refuses a call that could push the benchmark past its cap, and reserves its worst case. */
export async function ensureBudget(worstCaseUsd: number): Promise<void> {
  const l = await readLedger();
  if (l.spentUsd + reservedUsd + worstCaseUsd > BENCH_CAP_USD) {
    throw new BudgetError(
      `benchmark cap $${BENCH_CAP_USD} reached (spent $${l.spentUsd.toFixed(4)})`,
    );
  }
  reservedUsd += worstCaseUsd;
}

async function charge(phase: string, usd: number, reserved: number) {
  reservedUsd = Math.max(0, reservedUsd - reserved);
  await appendFile(LEDGER_LINES, `${JSON.stringify({ phase, usd } satisfies LedgerLine)}\n`);
}

/**
 * One Responses API call; returns the raw output text with usage, cost and latency. `reserved` is
 * the worst case passed to {@link ensureBudget} before it.
 */
export async function callEmber(
  phase: string,
  body: Record<string, unknown>,
  reserved = 0,
): Promise<CallResult> {
  const started = performance.now();
  let res: OpenAI.Responses.Response;
  try {
    res = (await ember().responses.create(
      body as unknown as OpenAI.Responses.ResponseCreateParamsNonStreaming,
    )) as OpenAI.Responses.Response;
  } catch (err) {
    reservedUsd = Math.max(0, reservedUsd - reserved);
    const latencyMs = Math.round(performance.now() - started);
    const msg = err instanceof Error ? err.message.slice(0, 200) : "request failed";
    return {
      ok: false,
      error: msg,
      text: "",
      usage: { inputTokens: 0, cachedTokens: 0, outputTokens: 0 },
      reasoningTokens: 0,
      costUsd: 0,
      latencyMs,
    };
  }
  const latencyMs = Math.round(performance.now() - started);
  const usage = res.usage
    ? toUsage(res.usage)
    : { inputTokens: 0, cachedTokens: 0, outputTokens: 0 };
  const cost = costUsd(usage);
  await charge(phase, cost, reserved);
  const incomplete = res.status && res.status !== "completed";
  return {
    ok: !incomplete,
    ...(incomplete
      ? { error: `status ${res.status}: ${res.incomplete_details?.reason ?? "?"}` }
      : {}),
    text: res.output_text ?? "",
    usage,
    reasoningTokens: res.usage?.output_tokens_details?.reasoning_tokens ?? 0,
    costUsd: cost,
    latencyMs,
  };
}
