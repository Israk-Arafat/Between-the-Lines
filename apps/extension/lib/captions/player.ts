import type { PlayerCaptionTrack, VideoInfo } from "./bridge.ts";
import { selectTrack } from "./tracks.ts";

/** The parts of YouTube's `#movie_player` API we use. All are optional: YouTube changes them. */
export interface YouTubePlayer extends HTMLElement {
  getPlayerResponse?(): RawPlayerResponse | undefined;
  getVideoData?(): { video_id?: string; title?: string } | undefined;
  getDuration?(): number;
  getOption?(module: string, option: string): unknown;
  setOption?(module: string, option: string, value: unknown): void;
  loadModule?(module: string): void;
  unloadModule?(module: string): void;
  isSubtitlesOn?(): boolean;
  toggleSubtitles?(): void;
}

interface RawTrack {
  languageCode?: string;
  kind?: string;
  vssId?: string;
  name?: { simpleText?: string; runs?: Array<{ text?: string }> };
}

export interface RawPlayerResponse {
  videoDetails?: { videoId?: string; title?: string; lengthSeconds?: string };
  captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: RawTrack[] } };
}

export function getPlayer(doc: Document = document): YouTubePlayer | null {
  return doc.getElementById("movie_player") as YouTubePlayer | null;
}

/** Normalizes `captions.playerCaptionsTracklistRenderer.captionTracks`. */
export function captionTracks(response: RawPlayerResponse | undefined): PlayerCaptionTrack[] {
  const raw = response?.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
  return raw.flatMap((t): PlayerCaptionTrack[] => {
    if (!t.languageCode) return [];
    const track: PlayerCaptionTrack = { languageCode: t.languageCode };
    if (t.kind) track.kind = t.kind;
    if (t.vssId) track.vssId = t.vssId;
    const name = t.name?.simpleText ?? t.name?.runs?.map((r) => r.text ?? "").join("");
    if (name) track.name = name;
    return [track];
  });
}

function safe<T>(fn: () => T): T | undefined {
  try {
    return fn();
  } catch {
    return undefined;
  }
}

function currentTrackOption(player: YouTubePlayer): Record<string, unknown> | undefined {
  const value = safe(() => player.getOption?.("captions", "track"));
  return value && typeof value === "object" ? (value as Record<string, unknown>) : undefined;
}

/** True when the player is currently showing captions. */
export function captionsOn(player: YouTubePlayer, doc: Document = document): boolean {
  const viaApi = safe(() => player.isSubtitlesOn?.());
  if (typeof viaApi === "boolean") return viaApi;
  const track = currentTrackOption(player);
  if (track && typeof track.languageCode === "string" && track.languageCode) return true;
  return doc.querySelector(".ytp-subtitles-button")?.getAttribute("aria-pressed") === "true";
}

/** Reads the current video's id, title, duration and caption tracks from the player. */
export function readVideoInfo(player: YouTubePlayer, doc: Document = document): VideoInfo | null {
  const response = safe(() => player.getPlayerResponse?.());
  const data = safe(() => player.getVideoData?.());
  const videoId = data?.video_id || response?.videoDetails?.videoId;
  if (!videoId) return null;
  // During SPA navigation the player response can still describe the previous video.
  const sameVideo = response?.videoDetails?.videoId === videoId;
  const duration =
    safe(() => player.getDuration?.()) || Number(response?.videoDetails?.lengthSeconds);
  return {
    type: "video",
    videoId,
    title: (data?.title || (sameVideo ? response?.videoDetails?.title : "") || "").slice(0, 1000),
    duration: Number.isFinite(duration) && duration > 0 ? duration : 0,
    tracks: sameVideo ? captionTracks(response).slice(0, 200) : [],
    captionsOn: captionsOn(player, doc),
  };
}

const HIDE_STYLE_ID = "btl-hide-captions";
const HIDE_CSS =
  ".ytp-caption-window-container, .caption-window, .ytp-caption-segment { visibility: hidden !important; }";

function setCaptionsHidden(hidden: boolean, doc: Document): void {
  const existing = doc.getElementById(HIDE_STYLE_ID);
  if (!hidden) {
    existing?.remove();
    return;
  }
  if (existing) return;
  const style = doc.createElement("style");
  style.id = HIDE_STYLE_ID;
  style.textContent = HIDE_CSS;
  (doc.head ?? doc.documentElement).append(style);
}

/** YouTube remembers caption choices in localStorage ("sticky" captions); we restore them. */
function snapshotCaptionPrefs(storage: Storage | undefined): Map<string, string | null> {
  const prefs = new Map<string, string | null>();
  if (!storage) return prefs;
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key && /caption|subtitle/i.test(key)) prefs.set(key, storage.getItem(key));
  }
  for (const key of ["yt-player-sticky-caption", "yt-player-caption-display-settings"]) {
    if (!prefs.has(key)) prefs.set(key, storage.getItem(key));
  }
  return prefs;
}

function restoreCaptionPrefs(
  storage: Storage | undefined,
  prefs: Map<string, string | null>,
): void {
  if (!storage) return;
  for (const [key, value] of prefs) {
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, value);
  }
}

function playerTrackFor(player: YouTubePlayer, wanted: PlayerCaptionTrack): unknown {
  const list = safe(() => player.getOption?.("captions", "tracklist"));
  if (Array.isArray(list)) {
    const match = list.find(
      (t) =>
        t &&
        typeof t === "object" &&
        (t as RawTrack).languageCode === wanted.languageCode &&
        ((t as RawTrack).kind === "asr") === (wanted.kind === "asr"),
    );
    if (match) return match;
  }
  return wanted.kind
    ? { languageCode: wanted.languageCode, kind: wanted.kind }
    : { languageCode: wanted.languageCode };
}

export type EnableMethod = "api" | "button";

export type EnableOutcome =
  | { status: "requested"; track: PlayerCaptionTrack; wasOn: boolean; restore: Promise<boolean> }
  | { status: "no-player" | "no-tracks" | "failed"; detail?: string };

/**
 * Turns on captions so the player fetches a track (with its `pot` token), then after
 * `holdMs` restores the user's previous caption state. If captions were off, they stay hidden
 * the whole time and YouTube's remembered caption preference is put back. `restore` resolves
 * with whether captions are on afterwards.
 *
 * `"api"` selects the best track through the player API; `"button"` clicks the CC button, as a
 * user would, for when the API call didn't make the player fetch anything.
 */
export function enableCaptionsBriefly(
  player: YouTubePlayer | null,
  holdMs: number,
  method: EnableMethod = "api",
  doc: Document = document,
  storage: Storage | undefined = globalThis.localStorage,
): EnableOutcome {
  if (!player?.setOption || !player.getPlayerResponse) return { status: "no-player" };
  const track = selectTrack(captionTracks(safe(() => player.getPlayerResponse?.())));
  if (!track) return { status: "no-tracks" };

  const wasOn = captionsOn(player, doc);
  const previous = currentTrackOption(player);
  const prefs = snapshotCaptionPrefs(storage);
  if (!wasOn) setCaptionsHidden(true, doc);

  const button = doc.querySelector<HTMLElement>(".ytp-subtitles-button");
  if (method === "button" && !button) {
    if (!wasOn) setCaptionsHidden(false, doc);
    return { status: "no-player", detail: "no CC button" };
  }

  try {
    if (method === "button" && button) {
      // When captions are already on, turning them off and on again makes the player refetch.
      if (wasOn) button.click();
      button.click();
    } else {
      player.loadModule?.("captions");
      player.setOption("captions", "track", playerTrackFor(player, track));
    }
  } catch (error) {
    if (!wasOn) setCaptionsHidden(false, doc);
    return { status: "failed", detail: String(error).slice(0, 300) };
  }

  const restore = new Promise<boolean>((resolve) => {
    setTimeout(() => {
      safe(() => {
        if (method === "button") {
          if (!wasOn && captionsOn(player, doc)) button?.click();
        } else if (wasOn) {
          if (previous) player.setOption?.("captions", "track", previous);
        } else {
          player.setOption?.("captions", "track", {});
          player.unloadModule?.("captions");
          if (captionsOn(player, doc)) player.toggleSubtitles?.();
        }
      });
      restoreCaptionPrefs(storage, prefs);
      // Keep the overlay hidden a moment longer so the caption window doesn't flash.
      setTimeout(() => {
        if (!wasOn) setCaptionsHidden(false, doc);
        resolve(captionsOn(player, doc));
      }, 500);
    }, holdMs);
  });
  return { status: "requested", track, wasOn, restore };
}
