import { describe, expect, it } from "vitest";
import { parseTimedTextBody, parseTimedTextXml } from "../lib/captions/timedtext.ts";
import {
  isTimedTextUrl,
  isTranscriptUrl,
  parseTimedTextUrl,
  videoIdFromPageUrl,
} from "../lib/captions/urls.ts";

const ASR_URL =
  "https://www.youtube.com/api/timedtext?v=dQw4w9WgXcQ&ei=abc&caps=asr&opi=1&xoaf=5&hl=en&ip=0.0.0.0&lang=en&kind=asr&fmt=json3&xorb=2&pot=TOKEN&c=WEB";

describe("timedtext URLs", () => {
  it("matches only the player's timedtext requests on YouTube hosts", () => {
    expect(isTimedTextUrl(ASR_URL)).toBe(true);
    expect(isTimedTextUrl("/api/timedtext?v=dQw4w9WgXcQ&lang=en")).toBe(true);
    expect(isTimedTextUrl("https://m.youtube.com/api/timedtext?v=x")).toBe(true);
    expect(isTimedTextUrl("https://www.youtube.com/api/stats/watchtime?v=x")).toBe(false);
    expect(isTimedTextUrl("https://evil.example/api/timedtext?v=x")).toBe(false);
    expect(isTimedTextUrl("https://notyoutube.com/api/timedtext")).toBe(false);
    expect(isTimedTextUrl("http://[bad")).toBe(false);
  });

  it("matches the transcript panel's data request", () => {
    expect(
      isTranscriptUrl("https://www.youtube.com/youtubei/v1/get_transcript?prettyPrint=false"),
    ).toBe(true);
    expect(isTranscriptUrl("https://www.youtube.com/youtubei/v1/player")).toBe(false);
  });

  it("reads video id, language, ASR flag, translation and format", () => {
    expect(parseTimedTextUrl(ASR_URL)).toEqual({
      videoId: "dQw4w9WgXcQ",
      lang: "en",
      kind: "asr",
      fmt: "json3",
    });
    expect(
      parseTimedTextUrl(
        "https://www.youtube.com/api/timedtext?v=dQw4w9WgXcQ&lang=de&tlang=en&fmt=vtt",
      ),
    ).toEqual({
      videoId: "dQw4w9WgXcQ",
      lang: "de",
      kind: "manual",
      translatedTo: "en",
      fmt: "vtt",
    });
    expect(parseTimedTextUrl("https://www.youtube.com/api/timedtext?v=dQw4w9WgXcQ")?.fmt).toBe(
      "srv1",
    );
    expect(parseTimedTextUrl("https://www.youtube.com/api/timedtext?lang=en")).toBeNull();
  });

  it("reads the video id from page URLs", () => {
    expect(videoIdFromPageUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10s")).toBe(
      "dQw4w9WgXcQ",
    );
    expect(videoIdFromPageUrl("https://www.youtube.com/shorts/abcdEFGH123")).toBe("abcdEFGH123");
    expect(videoIdFromPageUrl("https://www.youtube.com/")).toBeNull();
    expect(videoIdFromPageUrl("https://www.youtube.com/results?search_query=x")).toBeNull();
  });
});

describe("timedtext bodies", () => {
  it("parses json3, keeping ASR word timings", () => {
    const body = JSON.stringify({
      events: [
        { tStartMs: 0, dDurationMs: 5000 },
        {
          tStartMs: 1000,
          dDurationMs: 2000,
          segs: [{ utf8: "hi" }, { utf8: " there", tOffsetMs: 600 }],
        },
      ],
    });
    expect(parseTimedTextBody(body, "json3")).toEqual([
      {
        start: 1,
        end: 3,
        text: "hi there",
        words: [
          { start: 1, text: "hi" },
          { start: 1.6, text: "there" },
        ],
      },
    ]);
  });

  it("parses srv3 and srv1 XML, decoding entities", () => {
    const srv3 =
      '<timedtext format="3"><body><p t="1500" d="2000">Tom &amp; Jerry</p><p t="4000" d="1000"><s>a</s><s> b</s></p></body></timedtext>';
    expect(parseTimedTextXml(srv3)).toEqual([
      { start: 1.5, end: 3.5, text: "Tom & Jerry" },
      { start: 4, end: 5, text: "a b" },
    ]);
    const srv1 = '<transcript><text start="2.5" dur="1.25">It&#39;s fine</text></transcript>';
    expect(parseTimedTextBody(srv1, "srv1")).toEqual([
      { start: 2.5, end: 3.75, text: "It's fine" },
    ]);
  });

  it("returns no cues for the empty 200 YouTube sends without a pot token", () => {
    expect(parseTimedTextBody("", "json3")).toEqual([]);
  });
});
