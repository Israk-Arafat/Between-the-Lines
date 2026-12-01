const YOUTUBE_HOST = /(^|\.)youtube\.com$/;

function toUrl(url: string | URL, base = "https://www.youtube.com/"): URL | null {
  try {
    return new URL(url, base);
  } catch {
    return null;
  }
}

/** True for the player's caption requests (`/api/timedtext`) on a YouTube host. */
export function isTimedTextUrl(url: string | URL): boolean {
  const parsed = toUrl(url);
  return !!parsed && YOUTUBE_HOST.test(parsed.hostname) && parsed.pathname === "/api/timedtext";
}

/** True for the transcript panel's data request (`/youtubei/v1/get_transcript`). */
export function isTranscriptUrl(url: string | URL): boolean {
  const parsed = toUrl(url);
  return (
    !!parsed &&
    YOUTUBE_HOST.test(parsed.hostname) &&
    parsed.pathname === "/youtubei/v1/get_transcript"
  );
}

export type TimedTextFormat = "json3" | "vtt" | "srv3" | "srv1";

export interface TimedTextParams {
  videoId: string;
  /** Language of the source track. */
  lang: string;
  kind: "asr" | "manual";
  /** Machine-translated target language (`tlang`), if the user picked auto-translate. */
  translatedTo?: string;
  fmt: TimedTextFormat;
}

/** Reads the video id, language, ASR flag and format from a timedtext URL. */
export function parseTimedTextUrl(url: string | URL): TimedTextParams | null {
  const parsed = toUrl(url);
  if (!parsed || !isTimedTextUrl(parsed)) return null;
  const q = parsed.searchParams;
  const videoId = q.get("v") ?? "";
  if (!/^[A-Za-z0-9_-]{6,20}$/.test(videoId)) return null;
  const rawFmt = q.get("fmt") ?? "srv1";
  const fmt: TimedTextFormat =
    rawFmt === "json3" || rawFmt === "vtt" ? rawFmt : rawFmt === "srv3" ? "srv3" : "srv1";
  const params: TimedTextParams = {
    videoId,
    lang: q.get("lang") ?? "",
    kind: q.get("kind") === "asr" ? "asr" : "manual",
    fmt,
  };
  const tlang = q.get("tlang");
  if (tlang) params.translatedTo = tlang;
  return params;
}

/** The video id of a YouTube page URL (`/watch?v=`, `/shorts/`, `/live/`, `/embed/`), or null. */
export function videoIdFromPageUrl(url: string | URL): string | null {
  const parsed = toUrl(url);
  if (!parsed || !YOUTUBE_HOST.test(parsed.hostname)) return null;
  const id =
    parsed.pathname === "/watch"
      ? parsed.searchParams.get("v")
      : /^\/(?:shorts|live|embed)\/([^/?#]+)/.exec(parsed.pathname)?.[1];
  return id && /^[A-Za-z0-9_-]{6,20}$/.test(id) ? id : null;
}
