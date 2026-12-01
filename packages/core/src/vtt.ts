/** One spoken description in a `kind="descriptions"` text track. Times are seconds. */
export interface DescriptionCue {
  start: number;
  end: number;
  text: string;
  /** Optional cue identifier, e.g. the gap id. */
  id?: string;
}

/** Formats seconds as a WebVTT timestamp, `hh:mm:ss.mmm`. */
export function formatTimestamp(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    throw new RangeError(`Invalid timestamp: ${seconds}`);
  }
  const totalMs = Math.round(seconds * 1000);
  const ms = totalMs % 1000;
  const totalSeconds = (totalMs - ms) / 1000;
  const s = totalSeconds % 60;
  const m = Math.floor(totalSeconds / 60) % 60;
  const h = Math.floor(totalSeconds / 3600);
  return `${pad(h, 2)}:${pad(m, 2)}:${pad(s, 2)}.${pad(ms, 3)}`;
}

/** Escapes cue text for WebVTT and folds it onto one line so it cannot end the cue early. */
export function escapeCueText(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Serialises description cues to a WebVTT file suitable for `<track kind="descriptions">`.
 * Cues are sorted by start time; empty cues are skipped.
 */
export function toWebVtt(cues: readonly DescriptionCue[]): string {
  const blocks = ["WEBVTT"];
  const sorted = cues.slice().sort((a, b) => a.start - b.start || a.end - b.end);
  for (const cue of sorted) {
    if (!(cue.end > cue.start)) {
      throw new RangeError(`Cue must end after it starts: ${cue.start} --> ${cue.end}`);
    }
    const text = escapeCueText(cue.text);
    if (!text) continue;
    const id = cue.id?.replace(/-->/g, "->").replace(/\s+/g, " ").trim();
    const timing = `${formatTimestamp(cue.start)} --> ${formatTimestamp(cue.end)}`;
    blocks.push([id, timing, text].filter(Boolean).join("\n"));
  }
  return `${blocks.join("\n\n")}\n`;
}

function pad(value: number, width: number): string {
  return String(value).padStart(width, "0");
}
