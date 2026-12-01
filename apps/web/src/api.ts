import { BudgetStatus, type CaptionCue, parseSubtitles, Track } from "@btl/core";
import { API_BASE, FILM } from "./config.ts";

export type TrackSource = "api" | "bundled";

export interface LoadedTrack {
  track: Track;
  source: TrackSource;
}

async function fetchJson(url: string, timeoutMs = 6000): Promise<unknown> {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
  return res.json();
}

/** The description track from the API, or the bundled snapshot if the API is unreachable. */
export async function loadTrack(): Promise<LoadedTrack> {
  const url = `${API_BASE}/v1/tracks/${FILM.videoId}?mode=${FILM.mode}`;
  try {
    return { track: Track.parse(await fetchJson(url)), source: "api" };
  } catch (error) {
    console.warn("Track API unavailable, using the bundled copy", error);
    return { track: Track.parse(await fetchJson(FILM.fallbackTrackUrl)), source: "bundled" };
  }
}

export async function loadCaptions(): Promise<CaptionCue[]> {
  const res = await fetch(FILM.captionsUrl);
  if (!res.ok) throw new Error(`${res.status} loading captions`);
  return parseSubtitles(await res.text());
}

export async function loadBudget(): Promise<BudgetStatus> {
  return BudgetStatus.parse(await fetchJson(`${API_BASE}/v1/budget`));
}
