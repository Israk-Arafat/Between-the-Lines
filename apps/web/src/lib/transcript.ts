export type EntryKind = "description" | "dialogue";

export interface TranscriptEntry {
  key: string;
  kind: EntryKind;
  start: number;
  end: number;
  text: string;
}

interface Timed {
  start: number;
  end: number;
  text: string;
}

/** Interleaves dialogue and description cues by start time (dialogue first on ties). */
export function buildTranscript(
  dialogue: readonly Timed[],
  descriptions: readonly Timed[],
): TranscriptEntry[] {
  const entries: TranscriptEntry[] = [
    ...dialogue.map((c, i) => ({ ...pick(c), key: `dl-${i}`, kind: "dialogue" as const })),
    ...descriptions.map((c, i) => ({ ...pick(c), key: `ad-${i}`, kind: "description" as const })),
  ];
  return entries
    .filter((e) => e.text !== "")
    .sort((a, b) => a.start - b.start || rank(a.kind) - rank(b.kind));
}

function pick({ start, end, text }: Timed) {
  return { start, end, text: text.replace(/\s+/g, " ").trim() };
}

function rank(kind: EntryKind): number {
  return kind === "dialogue" ? 0 : 1;
}

/**
 * The cues that start inside an excerpt [from, to) of a longer video, moved onto the excerpt's
 * own clock (from becomes 0) and cut at its end.
 */
export function excerptCues<T extends Timed>(cues: readonly T[], from: number, to: number): T[] {
  return cues
    .filter((c) => c.start >= from && c.start < to)
    .map((c) => ({ ...c, start: c.start - from, end: Math.min(c.end, to) - from }));
}

/** `m:ss` or `h:mm:ss`. */
export function formatClock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const s = total % 60;
  const m = Math.floor(total / 60) % 60;
  const h = Math.floor(total / 3600);
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** Spoken form of a clock time, e.g. "1 minute 5 seconds", for accessible labels. */
export function spokenClock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  const parts: string[] = [];
  if (m) parts.push(`${m} minute${m === 1 ? "" : "s"}`);
  if (s || !m) parts.push(`${s} second${s === 1 ? "" : "s"}`);
  return parts.join(" ");
}

/** Dollars with enough precision to show fractions of a cent. */
export function formatUsd(value: number): string {
  if (value === 0) return "$0";
  if (value >= 1) return `$${value.toFixed(2)}`;
  if (value >= 0.01) return `$${value.toFixed(3)}`;
  return `$${value.toPrecision(2)}`;
}
