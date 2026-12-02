/**
 * Writes `apps/web/public/library.json`, the showcase gallery's manifest: every library video
 * with a finished description track, its licence and credit, and per mode the cue count, cost and
 * the deployed API's track URL.
 *
 *   pnpm --filter @btl/scripts library
 *
 * Reads the batch's `media/<id>.<mode>.json` files and checks each against
 * `GET /v1/tracks/:id?mode=` (free); only tracks the API serves as `complete` are listed.
 */
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DescribeMode, PROMPT_VERSION } from "@btl/core";
import { getFilms } from "./films.ts";
import { DEPLOYED_API } from "./lib/plan.ts";
import { REPO_ROOT, trackPath } from "./paths.ts";

const OUT = join(REPO_ROOT, "apps", "web", "public", "library.json");

interface LocalTrack {
  pipelineVersion: string;
  status: string;
  generatedAt: string;
  cues: unknown[];
  stats: { costUsd: number; durationSeconds: number; calls: number; overBudgetCues: number };
}

async function apiTrack(id: string, mode: string) {
  const res = await fetch(`${DEPLOYED_API}/v1/tracks/${id}?mode=${mode}&version=${PROMPT_VERSION}`);
  if (!res.ok) return undefined;
  return (await res.json()) as { status: string; pipelineVersion: string; cues: unknown[] };
}

async function main() {
  const videos = [];
  for (const film of getFilms("all")) {
    const tracks = [];
    for (const mode of DescribeMode.options) {
      const path = trackPath(film.id, mode, "json");
      if (!existsSync(path)) continue;
      const local = JSON.parse(await readFile(path, "utf8")) as LocalTrack;
      if (local.status !== "complete" || local.pipelineVersion !== PROMPT_VERSION) continue;
      const served = await apiTrack(film.id, mode);
      if (served?.status !== "complete" || served.cues.length !== local.cues.length) {
        console.warn(`! ${film.id} ${mode}: API track missing, partial or different; skipped`);
        continue;
      }
      // Pinned, so a later prompt version cannot leave the published gallery without tracks.
      const base = `${DEPLOYED_API}/v1/tracks/${film.id}?mode=${mode}&version=${PROMPT_VERSION}`;
      tracks.push({
        mode,
        status: "complete",
        pipelineVersion: local.pipelineVersion,
        cueCount: local.cues.length,
        costUsd: Number(local.stats.costUsd.toFixed(5)),
        generatedAt: local.generatedAt,
        trackUrl: `${base}&format=vtt`,
        trackJsonUrl: base,
      });
    }
    if (tracks.length === 0) {
      console.warn(`- ${film.id}: no complete track yet`);
      continue;
    }
    videos.push({
      id: film.id,
      title: film.title,
      category: film.category,
      videoUrl: film.videoUrls[0],
      ...(film.subtitleUrls[0] ? { subtitleUrl: film.subtitleUrls[0] } : {}),
      hasDialogue: film.subtitleUrls.length > 0,
      license: film.license,
      attribution: film.attribution,
      sourcePage: film.sourcePage,
      durationSeconds: film.durationSeconds,
      ...(film.featured ? { featured: film.featured } : {}),
      ...(film.defaultMode && tracks.some((t) => t.mode === film.defaultMode)
        ? { defaultMode: film.defaultMode }
        : {}),
      tracks,
    });
    console.log(`✓ ${film.id}: ${tracks.map((t) => `${t.mode} ${t.cueCount} cues`).join(", ")}`);
  }

  const allTracks = videos.flatMap((v) => v.tracks);
  const library = {
    generatedAt: new Date().toISOString(),
    api: DEPLOYED_API,
    pipelineVersion: PROMPT_VERSION,
    totals: {
      videos: videos.length,
      tracks: allTracks.length,
      minutes: Number((videos.reduce((s, v) => s + v.durationSeconds, 0) / 60).toFixed(1)),
      cues: allTracks.reduce((s, t) => s + t.cueCount, 0),
      costUsd: Number(allTracks.reduce((s, t) => s + t.costUsd, 0).toFixed(5)),
    },
    videos,
  };
  await writeFile(OUT, `${JSON.stringify(library, null, 2)}\n`);
  console.log(`\nWrote ${OUT}: ${videos.length} videos, ${allTracks.length} tracks`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
