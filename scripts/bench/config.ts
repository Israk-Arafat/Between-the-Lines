/** Fixed test set and arms of the effort benchmark (docs/benchmark.md). */
import { join } from "node:path";
import type { DescribeMode } from "@btl/core";
import type { PresetName } from "../lib/plan.ts";
import { REPO_ROOT } from "../paths.ts";

export interface BenchClip {
  /** Film id in films.ts; its video is media/<film>.mp4. */
  film: string;
  category: string;
  /** Excerpt in seconds of the film; only narration windows fully inside it are described. */
  from: number;
  to: number;
  mode: DescribeMode;
  /** Adds extended-description windows (the web player pauses for these). */
  extended: boolean;
}

export const CLIPS: readonly BenchClip[] = [
  {
    film: "tears-of-steel",
    category: "Dialogue film",
    from: 30,
    to: 180,
    mode: "essential",
    extended: false,
  },
  {
    film: "big-buck-bunny",
    category: "Wordless animation",
    from: 60,
    to: 210,
    mode: "essential",
    extended: false,
  },
  {
    film: "one-week",
    category: "Silent film (intertitles)",
    from: 120,
    to: 270,
    mode: "essential",
    extended: false,
  },
  {
    film: "no-talk-marinara",
    category: "Watch-me-do-it tutorial",
    from: 30,
    to: 180,
    mode: "learning",
    extended: false,
  },
  {
    film: "blender-interface-overview",
    category: "Talk-heavy tutorial",
    from: 0,
    to: 150,
    mode: "learning",
    extended: true,
  },
  {
    film: "sintel",
    category: "Dialogue film",
    from: 120,
    to: 270,
    mode: "essential",
    extended: false,
  },
  {
    film: "coffee-run",
    category: "Wordless animation",
    from: 20,
    to: 170,
    mode: "essential",
    extended: false,
  },
  {
    film: "steamboat-willie",
    category: "Silent film (intertitles)",
    from: 60,
    to: 210,
    mode: "essential",
    extended: false,
  },
  {
    film: "origami-mouse",
    category: "Watch-me-do-it tutorial",
    from: 30,
    to: 180,
    mode: "learning",
    extended: false,
  },
  {
    film: "nasa-iss-orbit",
    category: "Talk-heavy tutorial",
    from: 0,
    to: 150,
    mode: "learning",
    extended: true,
  },
];

/** Reasoning efforts sent to Ember; the API exposes only minimal/low/medium, the rest are bench-only. */
export type BenchEffort = "minimal" | "low" | "medium" | "high" | "max";

export interface BenchArm {
  id: string;
  label: string;
  preset: PresetName;
  effort: BenchEffort;
  /** Only these clips (default: all). */
  clips?: readonly string[];
}

export const ARMS: readonly BenchArm[] = [
  {
    id: "live-minimal-512",
    label: "Live (minimal, 512 px)",
    preset: "standard",
    effort: "minimal",
  },
  { id: "q-minimal", label: "Quality, minimal", preset: "quality", effort: "minimal" },
  { id: "q-low", label: "Quality, low", preset: "quality", effort: "low" },
  { id: "q-medium", label: "Quality, medium (offline)", preset: "quality", effort: "medium" },
  { id: "q-high", label: "Quality, high", preset: "quality", effort: "high" },
  {
    id: "q-max",
    label: "Quality, max (3 clips)",
    preset: "quality",
    effort: "max",
    clips: ["tears-of-steel", "big-buck-bunny", "one-week"],
  },
];

/** Output-token cap per describe call: the API's 700/2,500, and more room above `medium`. */
export function benchMaxOutputTokens(effort: BenchEffort): number {
  if (effort === "minimal") return 700;
  if (effort === "low" || effort === "medium") return 2_500;
  return effort === "high" ? 8_000 : 16_000;
}

export const JUDGE_EFFORT = "high";
/** Stops the whole benchmark before its Meta spend crosses this (sweep + judge). */
export const BENCH_CAP_USD = 5;

/** Gitignored run data: one JSON per arm and clip, plus judge grades. */
export const BENCH_CACHE = join(REPO_ROOT, "scripts", ".cache", "bench");
export const BENCH_DOCS = join(REPO_ROOT, "docs", "benchmark");
const repSuffix = (rep: number) => (rep === 1 ? "" : `.r${rep}`);
/** Run `rep` of an arm on a film (replicate 1 has no suffix). */
export const runPath = (arm: string, film: string, rep = 1) =>
  join(BENCH_CACHE, "runs", arm, `${film}${repSuffix(rep)}.json`);
/** Grades go to `grades/` (or `grades-<tag>/` for a second judge pass over the same cues). */
export const gradePath = (arm: string, film: string, rep = 1, tag?: string) =>
  join(BENCH_CACHE, tag ? `grades-${tag}` : "grades", arm, `${film}${repSuffix(rep)}.json`);
export const LEDGER = join(BENCH_CACHE, "ledger.json");
export const LEDGER_LINES = join(BENCH_CACHE, "ledger.jsonl");
