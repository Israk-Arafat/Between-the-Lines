/**
 * The window.postMessage protocol between the MAIN-world hook (`youtube-main.content.ts`) and the
 * isolated-world content script (`youtube.content/`). The page can post anything on `window`, so
 * every message is validated before use.
 */

export const BRIDGE_SOURCE = "between-the-lines";
export const BRIDGE_VERSION = 1;
/** Caption bodies larger than this are ignored (a 3-hour ASR json3 track is about 2 MB). */
export const MAX_BODY_CHARS = 8_000_000;

/** A caption track as listed in the player response (`captionTracks`). */
export interface PlayerCaptionTrack {
  languageCode: string;
  /** `"asr"` for auto-generated tracks. */
  kind?: string;
  vssId?: string;
  name?: string;
}

/** MAIN → isolated: the body of a response the player fetched itself. */
export interface CapturedResponse {
  type: "timedtext" | "transcript";
  url: string;
  body: string;
}

/** MAIN → isolated: what the player knows about the current video. */
export interface VideoInfo {
  type: "video";
  videoId: string;
  title: string;
  /** Seconds; 0 when unknown. */
  duration: number;
  tracks: PlayerCaptionTrack[];
  captionsOn: boolean;
}

/** `restored` follows `requested` once the user's caption setting has been put back. */
export type EnableStatus = "requested" | "restored" | "no-player" | "no-tracks" | "failed";

/** MAIN → isolated: outcome of an `enable-captions` request. */
export interface EnableResult {
  type: "enable-result";
  videoId: string;
  status: EnableStatus;
  detail?: string;
}

/** Isolated → MAIN: briefly turn captions on so the player fetches a track, then restore. */
export interface EnableCaptionsRequest {
  type: "enable-captions";
  videoId: string;
  /** Hold captions on this long (ms) before restoring the user's setting. */
  holdMs: number;
  /** `"api"`: pick the best track via the player API. `"button"`: click the CC button. */
  method: "api" | "button";
}

/** Isolated → MAIN: resend the `video` message and replay recent captures. */
export interface SyncRequest {
  type: "sync";
}

export type MainToIsolated = CapturedResponse | VideoInfo | EnableResult;
export type IsolatedToMain = EnableCaptionsRequest | SyncRequest;

type Direction = "to-isolated" | "to-main";

interface Envelope<T> {
  source: typeof BRIDGE_SOURCE;
  v: typeof BRIDGE_VERSION;
  dir: Direction;
  msg: T;
}

function envelope<T>(dir: Direction, msg: T): Envelope<T> {
  return { source: BRIDGE_SOURCE, v: BRIDGE_VERSION, dir, msg };
}

export function toIsolated(msg: MainToIsolated): Envelope<MainToIsolated> {
  return envelope("to-isolated", msg);
}

export function toMain(msg: IsolatedToMain): Envelope<IsolatedToMain> {
  return envelope("to-main", msg);
}

type Obj = Record<string, unknown>;

const isObj = (value: unknown): value is Obj =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isStr = (value: unknown, max = 2048): value is string =>
  typeof value === "string" && value.length <= max;
export const isVideoId = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9_-]{6,20}$/.test(value);

function unwrap(data: unknown, dir: Direction): Obj | null {
  if (!isObj(data) || data.source !== BRIDGE_SOURCE || data.v !== BRIDGE_VERSION) return null;
  if (data.dir !== dir || !isObj(data.msg)) return null;
  return data.msg;
}

function readTrack(value: unknown): PlayerCaptionTrack | null {
  if (!isObj(value) || !isStr(value.languageCode, 32) || !value.languageCode) return null;
  const track: PlayerCaptionTrack = { languageCode: value.languageCode };
  if (isStr(value.kind, 16)) track.kind = value.kind;
  if (isStr(value.vssId, 128)) track.vssId = value.vssId;
  if (isStr(value.name, 200)) track.name = value.name;
  return track;
}

const ENABLE_STATUSES: readonly EnableStatus[] = [
  "requested",
  "restored",
  "no-player",
  "no-tracks",
  "failed",
];

/** Returns the message if `data` is a well-formed MAIN → isolated bridge message, else null. */
export function readMainMessage(data: unknown): MainToIsolated | null {
  const msg = unwrap(data, "to-isolated");
  if (!msg) return null;
  switch (msg.type) {
    case "timedtext":
    case "transcript":
      if (!isStr(msg.url, 8192) || !isStr(msg.body, MAX_BODY_CHARS)) return null;
      return { type: msg.type, url: msg.url, body: msg.body };
    case "video": {
      if (!isVideoId(msg.videoId) || !isStr(msg.title, 1000)) return null;
      const { duration } = msg;
      if (typeof duration !== "number" || !Number.isFinite(duration) || duration < 0) return null;
      if (!Array.isArray(msg.tracks) || msg.tracks.length > 200) return null;
      const tracks: PlayerCaptionTrack[] = [];
      for (const value of msg.tracks) {
        const track = readTrack(value);
        if (!track) return null;
        tracks.push(track);
      }
      return {
        type: "video",
        videoId: msg.videoId,
        title: msg.title,
        duration,
        tracks,
        captionsOn: msg.captionsOn === true,
      };
    }
    case "enable-result": {
      const status = ENABLE_STATUSES.find((s) => s === msg.status);
      if (!isVideoId(msg.videoId) || !status) return null;
      const result: EnableResult = { type: "enable-result", videoId: msg.videoId, status };
      if (isStr(msg.detail, 500)) result.detail = msg.detail;
      return result;
    }
    default:
      return null;
  }
}

/** Returns the message if `data` is a well-formed isolated → MAIN bridge message, else null. */
export function readIsolatedMessage(data: unknown): IsolatedToMain | null {
  const msg = unwrap(data, "to-main");
  if (!msg) return null;
  if (msg.type === "sync") return { type: "sync" };
  if (msg.type === "enable-captions" && isVideoId(msg.videoId)) {
    const holdMs =
      typeof msg.holdMs === "number" && Number.isFinite(msg.holdMs)
        ? Math.min(Math.max(msg.holdMs, 0), 15_000)
        : 3000;
    const method = msg.method === "button" ? "button" : "api";
    return { type: "enable-captions", videoId: msg.videoId, holdMs, method };
  }
  return null;
}
