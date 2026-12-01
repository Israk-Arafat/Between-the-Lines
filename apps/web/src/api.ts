import { BudgetStatus, type CaptionCue, parseSubtitles, Track } from "@btl/core";
import { useEffect, useState } from "react";
import { API_BASE } from "./config.ts";
import { fallbackTrackPath, type Library, type LibraryTrack, parseLibrary } from "./lib/library.ts";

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

/** A video's description track from the API, or its bundled snapshot if the API is unreachable. */
export async function loadTrack(videoId: string, entry: LibraryTrack): Promise<LoadedTrack> {
  try {
    return { track: Track.parse(await fetchJson(entry.trackJsonUrl)), source: "api" };
  } catch (error) {
    console.warn("Track API unavailable, using the bundled copy", error);
    const fallback = await fetchJson(fallbackTrackPath(videoId, entry.mode));
    return { track: Track.parse(fallback), source: "bundled" };
  }
}

export async function loadCaptions(url: string): Promise<CaptionCue[]> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} loading captions`);
  return parseSubtitles(await res.text());
}

export async function loadBudget(): Promise<BudgetStatus> {
  return BudgetStatus.parse(await fetchJson(`${API_BASE}/v1/budget`));
}

let libraryPromise: Promise<Library> | null = null;
let cachedLibrary: Library | null = null;

/** The showcase library, bundled as `/library.json`; fetched once per page load. */
export function loadLibrary(): Promise<Library> {
  libraryPromise ??= fetchJson("/library.json", 15_000).then((json) => {
    cachedLibrary = parseLibrary(json);
    return cachedLibrary;
  });
  libraryPromise.catch(() => {
    libraryPromise = null;
  });
  return libraryPromise;
}

export type LibraryState =
  | { status: "loading" }
  | { status: "error"; error: string }
  | { status: "ready"; library: Library };

/** Ready on the first render once loaded, so page headings don't remount (and lose focus). */
export function useLibrary(): LibraryState {
  const [state, setState] = useState<LibraryState>(() =>
    cachedLibrary ? { status: "ready", library: cachedLibrary } : { status: "loading" },
  );
  useEffect(() => {
    if (cachedLibrary) return;
    let cancelled = false;
    loadLibrary()
      .then((library) => !cancelled && setState({ status: "ready", library }))
      .catch((e: unknown) => !cancelled && setState({ status: "error", error: String(e) }));
    return () => {
      cancelled = true;
    };
  }, []);
  return state;
}
