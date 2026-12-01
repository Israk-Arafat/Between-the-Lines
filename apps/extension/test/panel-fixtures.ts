import type { CaptionState } from "../lib/captions/store.ts";
import type { DescriptionState } from "../lib/describe/session.ts";
import type { DescribeResultEvent } from "../lib/messaging.ts";
import type { NarrationLogEntry, NarrationState } from "../lib/narrate/narrator.ts";

export const VIDEO = "R6MlUcmOul8";

export function caption(overrides: Partial<CaptionState> = {}): CaptionState {
  return {
    videoId: VIDEO,
    title: "Tears of Steel",
    duration: 734,
    cues: [
      { start: 0.5, end: 2.5, text: "Celia, wait." },
      { start: 8, end: 10, text: "You're not ready." },
    ],
    gaps: [
      { id: "g2700", start: 2.7, end: 7.8, maxWords: 12 },
      { id: "g10200", start: 10.2, end: 20, maxWords: 24 },
    ],
    source: "timedtext",
    status: "ready",
    updatedAt: 1,
    ...overrides,
  };
}

export function description(overrides: Partial<DescriptionState> = {}): DescriptionState {
  return {
    videoId: VIDEO,
    mode: "essential",
    cues: [
      {
        gapId: "g2700",
        start: 2.7,
        end: 7.8,
        text: "A robot arm rises.",
        priority: "essential",
        source: "cache",
      },
    ],
    pending: [],
    status: "live",
    cache: "partial",
    spentUsd: 0,
    videoSpentUsd: 0,
    calls: 0,
    updatedAt: 1,
    ...overrides,
  };
}

export function logEntry(overrides: Partial<NarrationLogEntry> = {}): NarrationLogEntry {
  return {
    gapId: "g2700",
    text: "A robot arm rises.",
    priority: "essential",
    outcome: "spoken",
    output: "tts",
    at: 1,
    mediaTime: 2.7,
    gapStart: 2.7,
    gapEnd: 7.8,
    gapSeconds: 5.1,
    playbackRate: 1,
    rate: 1,
    estimatedSeconds: 2,
    speechFactor: 1,
    ...overrides,
  };
}

export function narration(overrides: Partial<NarrationState> = {}): NarrationState {
  return {
    videoId: VIDEO,
    enabled: true,
    output: "tts",
    speaking: null,
    ducked: false,
    speechFactor: 1,
    lastCue: null,
    counts: {
      spoken: 0,
      skippedLate: 0,
      skippedOverlap: 0,
      skippedRate: 0,
      interrupted: 0,
      cutAtDialogue: 0,
      repeats: 0,
      pauses: 0,
      measured: 0,
      talkOver: 0,
    },
    log: [],
    updatedAt: 1,
    ...overrides,
  };
}

export function result(overrides: Partial<DescribeResultEvent> = {}): DescribeResultEvent {
  return {
    videoId: VIDEO,
    gapIds: ["g10200"],
    cueCount: 1,
    costUsd: 0.0002,
    usage: { inputTokens: 2000, cachedTokens: 1500, outputTokens: 40 },
    latencyMs: 1900,
    leadSeconds: 1.5,
    ...overrides,
  };
}
