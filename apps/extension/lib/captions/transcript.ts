import type { CaptionCue } from "@btl/core";

/** A transcript row: a start time and the text spoken from there. */
export interface TranscriptRow {
  start: number;
  /** Seconds, when the source gives one (the get_transcript response does; the DOM doesn't). */
  end?: number;
  text: string;
}

/** Parses a transcript timestamp such as `0:07`, `12:34` or `1:02:03` into seconds. */
export function parseClock(value: string): number | null {
  const parts = value.trim().split(":");
  if (parts.length < 2 || parts.length > 3 || parts.some((p) => !/^\d{1,2}$/.test(p))) return null;
  return parts.reduce((total, part) => total * 60 + Number(part), 0);
}

/** Row selectors for each known transcript panel layout, newest first. */
export const TRANSCRIPT_LAYOUTS = [
  // 2026 view-model layout.
  {
    row: "transcript-segment-view-model",
    time: ".ytwTranscriptSegmentViewModelTimestamp",
    text: 'span[role="text"], .yt-core-attributed-string',
  },
  // Polymer layout (2020–2025).
  { row: "ytd-transcript-segment-renderer", time: ".segment-timestamp", text: ".segment-text" },
  // Original layout.
  { row: ".cue-group", time: ".cue-group-start-offset", text: ".cue" },
] as const;

const tidy = (text: string | null | undefined): string => (text ?? "").replace(/\s+/g, " ").trim();

/** Reads transcript rows from whichever panel layout is present under `root`. */
export function readTranscriptRows(root: ParentNode): TranscriptRow[] {
  for (const layout of TRANSCRIPT_LAYOUTS) {
    const elements = root.querySelectorAll(layout.row);
    if (!elements.length) continue;
    const rows: TranscriptRow[] = [];
    for (const element of elements) {
      const start = parseClock(tidy(element.querySelector(layout.time)?.textContent));
      const textNodes = element.querySelectorAll(layout.text);
      const text = tidy(Array.from(textNodes, (n) => n.textContent).join(" "));
      if (start !== null && text) rows.push({ start, text });
    }
    if (rows.length) return rows;
  }
  return [];
}

function textOf(value: unknown): string {
  if (typeof value !== "object" || value === null) return "";
  const v = value as { simpleText?: unknown; runs?: unknown; content?: unknown };
  if (typeof v.simpleText === "string") return v.simpleText;
  if (typeof v.content === "string") return v.content;
  if (Array.isArray(v.runs))
    return v.runs.map((r) => (r as { text?: string })?.text ?? "").join("");
  return "";
}

/**
 * Reads segments from a `/youtubei/v1/get_transcript` response. The renderer names have changed
 * over time, so this walks the JSON for any object with `startMs`, `endMs` and a text snippet.
 */
export function parseGetTranscript(input: string | unknown): TranscriptRow[] {
  const root = typeof input === "string" ? JSON.parse(input) : input;
  const rows: TranscriptRow[] = [];
  const stack: unknown[] = [root];
  while (stack.length) {
    const node = stack.pop();
    if (typeof node !== "object" || node === null) continue;
    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) stack.push(node[i]);
      continue;
    }
    const obj = node as Record<string, unknown>;
    if (obj.startMs !== undefined && obj.endMs !== undefined) {
      const start = Number(obj.startMs) / 1000;
      const end = Number(obj.endMs) / 1000;
      const text = tidy(textOf(obj.snippet ?? obj.text));
      if (Number.isFinite(start) && Number.isFinite(end) && text) {
        rows.push({ start, end, text });
        continue;
      }
    }
    for (const value of Object.values(obj).reverse()) stack.push(value);
  }
  return rows;
}

/** Conservative speaking time for a line: slow speech (2 words/s) plus a breath, at least 1 s. */
export function estimateSpeechSeconds(text: string): number {
  const words = text.split(/\s+/).filter(Boolean).length;
  return Math.max(1, words / 2 + 0.5);
}

/**
 * Turns transcript rows into caption cues. Transcript rows run back to back, so each cue ends at
 * the earlier of its estimated speaking time and the next row's start; the leftover becomes a gap.
 */
export function rowsToCues(rows: readonly TranscriptRow[], duration?: number): CaptionCue[] {
  const sorted = rows.slice().sort((a, b) => a.start - b.start);
  return sorted.map((row, i) => {
    const next = sorted[i + 1]?.start ?? duration ?? Number.POSITIVE_INFINITY;
    const limit = Math.min(row.end ?? next, next);
    const end = Math.min(limit, row.start + estimateSpeechSeconds(row.text));
    return {
      start: row.start,
      end: Math.max(row.start, Math.round(end * 1000) / 1000),
      text: row.text,
    };
  });
}
