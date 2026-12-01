/** One timed word inside a caption cue. Times are absolute seconds. */
export interface CueWord {
  start: number;
  text: string;
}

/** A caption cue. Times are absolute seconds. */
export interface CaptionCue {
  start: number;
  end: number;
  text: string;
  /** Word-level start times, when the source has them (YouTube ASR json3, YouTube VTT). */
  words?: CueWord[];
}

/** A dialogue-free window that a description can be spoken in. */
export interface Gap {
  /** Stable across re-planning: derived from the padded start time in ms. */
  id: string;
  start: number;
  end: number;
  maxWords: number;
}

export interface GapOptions {
  /** Video duration in seconds. When known, a trailing gap to the end is included. */
  duration?: number;
  /** Speech-rate multiplier for the TTS voice. Default 1.0; users may raise it to 1.4. */
  ttsRate?: number;
}

/** Silences shorter than this (seconds) are not worth describing in. */
export const MIN_GAP_SECONDS = 1.5;
/** Safety margin kept between narration and speech on each side (seconds). */
export const GAP_PADDING_SECONDS = 0.2;
/** Narration speed at ttsRate 1.0. */
export const WORDS_PER_SECOND = 2.5;
/**
 * Word timings only give start times. A word is assumed to end at the next word's start,
 * but never later than this after its own start, so a pause inside a cue can still be a gap.
 */
export const MAX_WORD_SECONDS = 0.8;

const EPSILON = 1e-9;

/** True when a cue or word carries no speech: `[Music]`, `(applause)`, `♪♪`, `>>` and the like. */
export function isNonSpeech(text: string): boolean {
  const rest = text
    .replace(/\[[^\]]*\]/g, "")
    .replace(/\([^)]*\)/g, "")
    .replace(/[♪♫♬♩\s>-]/g, "");
  return rest.length === 0;
}

/** Word budget for a silence of `silenceSeconds` (before padding). */
export function wordBudget(silenceSeconds: number, ttsRate = 1): number {
  const usable = silenceSeconds - 2 * GAP_PADDING_SECONDS;
  return Math.max(0, Math.floor(usable * WORDS_PER_SECOND * ttsRate + EPSILON));
}

/**
 * Turns caption cues into the dialogue-free gaps a narrator can speak in.
 * Non-speech cues count as silence. Gaps shorter than 1.5 s are dropped; the rest are padded
 * 0.2 s on each side, and `maxWords = floor((silence − 0.4) × 2.5 × ttsRate)`.
 */
export function planGaps(cues: readonly CaptionCue[], options: GapOptions = {}): Gap[] {
  const { duration, ttsRate = 1 } = options;
  const speech = mergeIntervals(cues.flatMap(speechIntervals));

  const silences: Array<[number, number]> = [];
  let cursor = 0;
  for (const [start, end] of speech) {
    if (start > cursor) silences.push([cursor, start]);
    cursor = Math.max(cursor, end);
  }
  if (duration !== undefined && duration > cursor) silences.push([cursor, duration]);

  const gaps: Gap[] = [];
  for (const [start, end] of silences) {
    const silence = end - start;
    if (silence + EPSILON < MIN_GAP_SECONDS) continue;
    const gapStart = round3(start + GAP_PADDING_SECONDS);
    gaps.push({
      id: `g${Math.round(gapStart * 1000)}`,
      start: gapStart,
      end: round3(end - GAP_PADDING_SECONDS),
      maxWords: wordBudget(silence, ttsRate),
    });
  }
  return gaps;
}

function speechIntervals(cue: CaptionCue): Array<[number, number]> {
  if (cue.end <= cue.start) return [];
  if (!cue.words?.length) return isNonSpeech(cue.text) ? [] : [[cue.start, cue.end]];

  const words = cue.words
    .filter((w) => !isNonSpeech(w.text))
    .slice()
    .sort((a, b) => a.start - b.start);
  return words.map((word, i): [number, number] => {
    const next = words[i + 1]?.start ?? Number.POSITIVE_INFINITY;
    const start = Math.max(cue.start, word.start);
    return [start, Math.max(start, Math.min(next, start + MAX_WORD_SECONDS, cue.end))];
  });
}

function mergeIntervals(intervals: Array<[number, number]>): Array<[number, number]> {
  const sorted = intervals.slice().sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [];
  for (const [start, end] of sorted) {
    const last = merged.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return merged;
}

function round3(seconds: number): number {
  return Math.round(seconds * 1000) / 1000;
}

/** YouTube's `fmt=json3` timed-text document. */
export interface Json3Document {
  events?: Array<{
    tStartMs?: number;
    dDurationMs?: number;
    aAppend?: number;
    segs?: Array<{ utf8?: string; tOffsetMs?: number }>;
  }>;
}

/** Parses YouTube json3 captions. ASR tracks keep their per-word `tOffsetMs` timings. */
export function parseJson3(input: string | Json3Document): CaptionCue[] {
  const doc: Json3Document = typeof input === "string" ? JSON.parse(input) : input;
  const cues: CaptionCue[] = [];
  for (const event of doc.events ?? []) {
    if (!event.segs?.length || event.tStartMs === undefined) continue;
    const text = event.segs
      .map((s) => s.utf8 ?? "")
      .join("")
      .trim();
    if (!text) continue;

    const startMs = event.tStartMs;
    const cue: CaptionCue = {
      start: startMs / 1000,
      end: (startMs + (event.dDurationMs ?? 0)) / 1000,
      text,
    };
    if (event.segs.length > 1 && event.segs.some((s) => s.tOffsetMs !== undefined)) {
      cue.words = event.segs.flatMap((s) => {
        const word = (s.utf8 ?? "").trim();
        return word ? [{ start: (startMs + (s.tOffsetMs ?? 0)) / 1000, text: word }] : [];
      });
    }
    cues.push(cue);
  }
  return cues;
}

const TIMESTAMP = /^(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})$/;
const INLINE_TIMESTAMP = /<((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})>/g;

/** Parses `hh:mm:ss.mmm`, `mm:ss.mmm` or SRT's `hh:mm:ss,mmm` into seconds. */
export function parseTimestamp(value: string): number {
  const match = TIMESTAMP.exec(value.trim());
  if (!match) throw new SyntaxError(`Invalid timestamp: ${value}`);
  const [, h = "0", m = "0", s = "0", ms = "0"] = match;
  const totalMs =
    Number(h) * 3_600_000 + Number(m) * 60_000 + Number(s) * 1000 + Number(ms.padEnd(3, "0"));
  return totalMs / 1000;
}

/**
 * Parses a WebVTT or SRT file into caption cues. Markup is stripped and entities decoded.
 * Inline `<00:00:01.234>` timestamps (YouTube's auto-caption VTT) become word timings.
 */
export function parseSubtitles(text: string): CaptionCue[] {
  const cues: CaptionCue[] = [];
  const blocks = text
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block.split("\n");
    const timing = lines.findIndex((line) => line.includes("-->"));
    if (timing === -1) continue;
    const [from = "", rest = ""] = lines[timing]?.split("-->") ?? [];
    let start: number;
    let end: number;
    try {
      start = parseTimestamp(from);
      end = parseTimestamp(rest.trim().split(/\s+/)[0] ?? "");
    } catch {
      continue;
    }
    const raw = lines.slice(timing + 1).join("\n");

    const cue: CaptionCue = { start, end, text: cleanCueText(raw) };
    const words = inlineWords(raw, start);
    if (words) cue.words = words;
    cues.push(cue);
  }
  return cues;
}

function inlineWords(raw: string, cueStart: number): CueWord[] | undefined {
  if (!raw.match(INLINE_TIMESTAMP)) return undefined;
  const words: CueWord[] = [];
  let start = cueStart;
  for (const [i, part] of raw.split(INLINE_TIMESTAMP).entries()) {
    if (i % 2 === 1) {
      start = parseTimestamp(part);
      continue;
    }
    const word = cleanCueText(part);
    if (word) words.push({ start, text: word });
  }
  return words;
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00A0",
  lrm: "\u200E",
  rlm: "\u200F",
};

/** Strips WebVTT/SRT tags and decodes HTML entities. */
export function cleanCueText(raw: string): string {
  return raw
    .replace(/<[^>]*>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, name: string) => {
      if (name[0] === "#") {
        const code =
          name[1] === "x" || name[1] === "X"
            ? Number.parseInt(name.slice(2), 16)
            : Number(name.slice(1));
        return Number.isFinite(code) ? String.fromCodePoint(code) : entity;
      }
      return ENTITIES[name.toLowerCase()] ?? entity;
    })
    .trim();
}
