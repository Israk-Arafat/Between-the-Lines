import { DescribeMode, escapeCueText, formatTimestamp, parseSubtitles } from "@btl/core";
import { z } from "zod";

/** One finished description track of a library video (see docs/showcase.md). */
export const LibraryTrack = z.object({
  mode: DescribeMode,
  status: z.string(),
  pipelineVersion: z.string(),
  cueCount: z.number().int().nonnegative(),
  costUsd: z.number().nonnegative(),
  generatedAt: z.string(),
  /** WebVTT. */
  trackUrl: z.string().url(),
  /** `@btl/core` Track JSON. */
  trackJsonUrl: z.string().url(),
});
export type LibraryTrack = z.infer<typeof LibraryTrack>;

export const LibraryVideo = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  title: z.string(),
  category: z.string(),
  videoUrl: z.string().url(),
  /** The SRT the batch used; the browser gets a bundled WebVTT copy instead. */
  subtitleUrl: z.string().url().optional(),
  hasDialogue: z.boolean(),
  license: z.object({ name: z.string(), url: z.string().url() }),
  attribution: z.string(),
  sourcePage: z.string().url(),
  durationSeconds: z.number().positive(),
  /** Position in the gallery's "Best demos" row, 1 first. */
  featured: z.number().int().positive().optional(),
  /** The mode the player opens in when none is requested; essential if unset. */
  defaultMode: DescribeMode.optional(),
  tracks: z.array(LibraryTrack).min(1),
});
export type LibraryVideo = z.infer<typeof LibraryVideo>;

export const Library = z.object({
  generatedAt: z.string(),
  api: z.string().url(),
  pipelineVersion: z.string(),
  totals: z.object({
    videos: z.number(),
    tracks: z.number(),
    minutes: z.number(),
    cues: z.number(),
    costUsd: z.number(),
  }),
  videos: z.array(LibraryVideo),
});
export type Library = z.infer<typeof Library>;

/** The order modes are offered in, simplest first. */
export const MODE_ORDER: readonly DescribeMode[] = ["essential", "cinematic", "learning"];

export const MODE_INFO: Record<DescribeMode, { label: string; summary: string }> = {
  essential: { label: "Essential", summary: "Only what you need to follow the story." },
  cinematic: { label: "Cinematic", summary: "Adds mood, lighting and camera work." },
  learning: { label: "Learning", summary: "Reads on-screen text, diagrams and numbers." },
};

/** The video shown at `/watch` and by the landing page's "Watch the demo". */
export const DEMO_VIDEO_ID = "tears-of-steel";

/** Validates `library.json` and lists each video's tracks in {@link MODE_ORDER}. */
export function parseLibrary(json: unknown): Library {
  const library = Library.parse(json);
  for (const video of library.videos) {
    video.tracks.sort((a, b) => MODE_ORDER.indexOf(a.mode) - MODE_ORDER.indexOf(b.mode));
  }
  return library;
}

export function findVideo(library: Library, id: string): LibraryVideo | undefined {
  return library.videos.find((v) => v.id === id);
}

/**
 * The requested mode if the video has a track for it, else the video's default mode, else
 * essential, else its first track.
 */
export function selectTrack(
  video: LibraryVideo,
  requested: string | null | undefined,
): LibraryTrack {
  const tracks = video.tracks;
  return (
    tracks.find((t) => t.mode === requested) ??
    tracks.find((t) => t.mode === video.defaultMode) ??
    tracks.find((t) => t.mode === "essential") ??
    (tracks[0] as LibraryTrack)
  );
}

/** Bundled WebVTT dialogue captions, or null for a video without dialogue. */
export function captionsPath(video: LibraryVideo): string | null {
  return video.hasDialogue ? `/captions/${video.id}.en.vtt` : null;
}

/** Bundled snapshot of a track, used when the API is unreachable. */
export function fallbackTrackPath(id: string, mode: DescribeMode): string {
  return `/tracks/${id}.${mode}.json`;
}

export function posterPath(id: string): string {
  return `/posters/${id}.webp`;
}

/** The category without a trailing "no dialogue", which the UI shows as a badge instead. */
export function displayCategory(video: LibraryVideo): string {
  return video.category.replace(/,\s*no dialogue$/i, "");
}

/**
 * Converts SRT (or WebVTT) dialogue subtitles to WebVTT for a `<track kind="captions">`.
 * Markup is dropped, line breaks are kept and empty or zero-length cues are skipped.
 */
export function subtitlesToVtt(subtitles: string): string {
  const blocks = ["WEBVTT"];
  const cues = parseSubtitles(subtitles)
    .filter((c) => c.end > c.start)
    .sort((a, b) => a.start - b.start);
  for (const cue of cues) {
    const lines = cue.text
      .split("\n")
      .map(escapeCueText)
      .filter((line) => line !== "");
    if (!lines.length) continue;
    blocks.push(
      `${formatTimestamp(cue.start)} --> ${formatTimestamp(cue.end)}\n${lines.join("\n")}`,
    );
  }
  return `${blocks.join("\n\n")}\n`;
}

/** Plural-aware count, e.g. "1 description", "57 descriptions". */
export function plural(count: number, noun: string): string {
  return `${count.toLocaleString("en-US")} ${noun}${count === 1 ? "" : "s"}`;
}

export interface GallerySection {
  id: string;
  title: string;
  intro?: string;
  videos: LibraryVideo[];
}

/**
 * Fewer descriptions than this per minute, with dialogue, marks a talk-heavy video: its narrator
 * already says what is on screen, so it shows off little description.
 */
export const TALK_HEAVY_CUES_PER_MINUTE = 1;

export function isTalkHeavy(video: LibraryVideo): boolean {
  const cues = Math.max(...video.tracks.map((t) => t.cueCount));
  return video.hasDialogue && cues / (video.durationSeconds / 60) < TALK_HEAVY_CUES_PER_MINUTE;
}

/**
 * The gallery's shelves: the featured "Best demos" by rank, then films, how-tos and NASA
 * footage, and last the talk-heavy lessons. Each video appears once; empty shelves are dropped.
 */
export function gallerySections(videos: readonly LibraryVideo[]): GallerySection[] {
  const rest = videos.filter((v) => v.featured === undefined);
  const howTo = (v: LibraryVideo) => /tutorial|how-to/i.test(v.category);
  const nasa = (v: LibraryVideo) => v.id.startsWith("nasa-");
  const sections: GallerySection[] = [
    {
      id: "best",
      title: "Best demos",
      intro:
        "Start here. In these videos the story, the gag or the step is shown, not said, so the descriptions carry it.",
      videos: videos
        .filter((v) => v.featured !== undefined)
        .sort((a, b) => (a.featured ?? 0) - (b.featured ?? 0)),
    },
    {
      id: "films",
      title: "Films",
      videos: rest.filter((v) => !howTo(v) && !nasa(v) && !isTalkHeavy(v)),
    },
    { id: "how-to", title: "How-to", videos: rest.filter((v) => howTo(v) && !isTalkHeavy(v)) },
    { id: "nasa", title: "NASA", videos: rest.filter((v) => nasa(v) && !isTalkHeavy(v)) },
    {
      id: "talk-heavy",
      title: "Talk-heavy lessons",
      intro: "The narrator already says what is on screen, so these need only a few descriptions.",
      videos: rest.filter(isTalkHeavy),
    },
  ];
  return sections.filter((s) => s.videos.length > 0);
}
