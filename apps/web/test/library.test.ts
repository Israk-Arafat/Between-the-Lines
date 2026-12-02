import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  captionsPath,
  displayCategory,
  findVideo,
  gallerySections,
  type LibraryVideo,
  parseLibrary,
  selectTrack,
  subtitlesToVtt,
} from "../src/lib/library.ts";

const libraryJson = JSON.parse(
  readFileSync(new URL("../public/library.json", import.meta.url), "utf8"),
) as unknown;

function track(mode: string) {
  return {
    mode,
    status: "complete",
    pipelineVersion: "v3",
    cueCount: 3,
    costUsd: 0.001,
    generatedAt: "2026-12-01T00:00:00Z",
    trackUrl: `https://api.example/v1/tracks/x?mode=${mode}&format=vtt`,
    trackJsonUrl: `https://api.example/v1/tracks/x?mode=${mode}`,
  };
}

function video(modes: string[], hasDialogue = true) {
  return parseLibrary({
    generatedAt: "2026-12-01T00:00:00Z",
    api: "https://api.example",
    pipelineVersion: "v3",
    totals: { videos: 1, tracks: modes.length, minutes: 1, cues: 3, costUsd: 0.001 },
    videos: [
      {
        id: "x",
        title: "X",
        category: "Test",
        videoUrl: "https://media.example/x.mp4",
        hasDialogue,
        license: { name: "CC BY 4.0", url: "https://creativecommons.org/licenses/by/4.0/" },
        attribution: "X © Someone",
        sourcePage: "https://example.org/",
        durationSeconds: 60,
        tracks: modes.map(track),
      },
    ],
  }).videos[0] as LibraryVideo;
}

describe("parseLibrary", () => {
  it("accepts the published library.json", () => {
    const library = parseLibrary(libraryJson);
    expect(library.videos).toHaveLength(library.totals.videos);
    expect(library.videos.flatMap((v) => v.tracks)).toHaveLength(library.totals.tracks);
    expect(findVideo(library, "tears-of-steel")?.title).toBe("Tears of Steel");
    expect(findVideo(library, "nope")).toBeUndefined();
  });

  it("orders each video's tracks essential, cinematic, learning", () => {
    expect(video(["learning", "cinematic", "essential"]).tracks.map((t) => t.mode)).toEqual([
      "essential",
      "cinematic",
      "learning",
    ]);
  });

  it("rejects a video without tracks or with an unknown mode", () => {
    expect(() => video([])).toThrow();
    expect(() => video(["verbose"])).toThrow();
  });
});

describe("selectTrack", () => {
  it("opens in the video's default mode unless another is requested", () => {
    const v = { ...video(["essential", "cinematic"]), defaultMode: "cinematic" as const };
    expect(selectTrack(v, null).mode).toBe("cinematic");
    expect(selectTrack(v, "essential").mode).toBe("essential");
    expect(selectTrack({ ...v, defaultMode: "learning" }, null).mode).toBe("essential");
  });

  it("uses the requested mode when the video has it", () => {
    expect(selectTrack(video(["essential", "learning"]), "learning").mode).toBe("learning");
  });

  it("falls back to essential for a missing or unknown mode", () => {
    const v = video(["cinematic", "essential"]);
    expect(selectTrack(v, "learning").mode).toBe("essential");
    expect(selectTrack(v, null).mode).toBe("essential");
    expect(selectTrack(v, "bogus").mode).toBe("essential");
  });

  it("falls back to the first track when there is no essential one", () => {
    expect(selectTrack(video(["learning", "cinematic"]), undefined).mode).toBe("cinematic");
  });
});

describe("captionsPath", () => {
  it("points dialogue videos at their bundled VTT and has none for dialogue-free ones", () => {
    expect(captionsPath(video(["essential"]))).toBe("/captions/x.en.vtt");
    expect(captionsPath(video(["essential"], false))).toBeNull();
  });
});

describe("displayCategory", () => {
  it("drops a trailing 'no dialogue', which the badge already says", () => {
    const library = parseLibrary(libraryJson);
    const category = (id: string) => displayCategory(findVideo(library, id) as LibraryVideo);
    expect(category("big-buck-bunny")).toBe("Animated comedy");
    expect(category("nasa-mobile-launcher")).toBe("Space footage (NASA)");
    expect(category("sintel")).toBe("Animated fantasy");
  });
});

describe("subtitlesToVtt", () => {
  it("converts SRT to WebVTT, keeping line breaks and escaping text", () => {
    const srt = [
      "\uFEFF1",
      "00:00:01,000 --> 00:00:02,500",
      "<i>Hello</i> & welcome",
      "",
      "2",
      "00:01:02,040 --> 00:01:04,000",
      "- Ready?",
      "- Always <3",
      "",
    ].join("\r\n");
    expect(subtitlesToVtt(srt)).toBe(
      [
        "WEBVTT",
        "",
        "00:00:01.000 --> 00:00:02.500",
        "Hello &amp; welcome",
        "",
        "00:01:02.040 --> 00:01:04.000",
        "- Ready?",
        "- Always &lt;3",
        "",
      ].join("\n"),
    );
  });

  it("skips empty, zero-length and malformed cues and sorts by start", () => {
    const srt = [
      "1\n00:00:05,000 --> 00:00:06,000\nLater",
      "2\n00:00:01,000 --> 00:00:01,000\nZero length",
      "3\n00:00:02,000 --> 00:00:03,000\n<b></b>",
      "4\nnot a timing --> nope\nBroken",
      "5\n00:00:00,500 --> 00:00:01,500\nFirst",
    ].join("\n\n");
    expect(subtitlesToVtt(srt)).toBe(
      "WEBVTT\n\n00:00:00.500 --> 00:00:01.500\nFirst\n\n00:00:05.000 --> 00:00:06.000\nLater\n",
    );
  });
});

describe("gallerySections", () => {
  const make = (id: string, patch: Partial<LibraryVideo>): LibraryVideo => ({
    ...video(["essential"], false),
    id,
    ...patch,
  });

  it("puts featured videos first by rank and talk-heavy lessons last, each once", () => {
    const videos = [
      make("nasa-lesson", { hasDialogue: true, durationSeconds: 420 }),
      make("film", {}),
      make("tutorial", { category: "Software tutorial", featured: 2 }),
      make("hero", { featured: 1 }),
      make("recipe", { category: "Cooking how-to" }),
      make("nasa-timelapse", {}),
    ];
    expect(gallerySections(videos).map((s) => [s.id, s.videos.map((v) => v.id)])).toEqual([
      ["best", ["hero", "tutorial"]],
      ["films", ["film"]],
      ["how-to", ["recipe"]],
      ["nasa", ["nasa-timelapse"]],
      ["talk-heavy", ["nasa-lesson"]],
    ]);
  });
});
