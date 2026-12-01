import { type CaptionCue, parseJson3, parseSubtitles } from "@btl/core";
import type { TimedTextFormat } from "./urls.ts";

const XML_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00A0",
};

function decodeXml(text: string): string {
  return text
    .replace(/<[^>]*>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, name: string) => {
      if (name[0] === "#") {
        const code =
          name[1]?.toLowerCase() === "x"
            ? Number.parseInt(name.slice(2), 16)
            : Number(name.slice(1));
        return Number.isFinite(code) ? String.fromCodePoint(code) : entity;
      }
      return XML_ENTITIES[name.toLowerCase()] ?? entity;
    })
    .replace(/\s+/g, " ")
    .trim();
}

function attr(attrs: string, name: string): number | undefined {
  const match = new RegExp(`\\b${name}="([\\d.]+)"`).exec(attrs);
  return match ? Number(match[1]) : undefined;
}

/** Parses the XML formats: srv3 (`<p t="ms" d="ms">`) and srv1 (`<text start="s" dur="s">`). */
export function parseTimedTextXml(xml: string): CaptionCue[] {
  const cues: CaptionCue[] = [];
  for (const [, attrs = "", inner = ""] of xml.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/g)) {
    const t = attr(attrs, "t");
    if (t === undefined) continue;
    const text = decodeXml(inner);
    if (text) cues.push({ start: t / 1000, end: (t + (attr(attrs, "d") ?? 0)) / 1000, text });
  }
  for (const [, attrs = "", inner = ""] of xml.matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/g)) {
    const start = attr(attrs, "start");
    if (start === undefined) continue;
    const text = decodeXml(inner);
    if (text) cues.push({ start, end: start + (attr(attrs, "dur") ?? 0), text });
  }
  return cues.sort((a, b) => a.start - b.start);
}

/** Parses a captured timedtext body in whichever format the player asked for. */
export function parseTimedTextBody(body: string, fmt: TimedTextFormat): CaptionCue[] {
  const trimmed = body.trimStart();
  if (!trimmed) return [];
  if (fmt === "json3" || trimmed.startsWith("{")) return parseJson3(trimmed);
  if (fmt === "vtt" || trimmed.startsWith("WEBVTT")) return parseSubtitles(trimmed);
  return parseTimedTextXml(trimmed);
}
