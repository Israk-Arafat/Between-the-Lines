import type { NarrationOutput } from "./narrator.ts";

/**
 * Smart pause: pause the video to describe an important visual that no dialogue gap can fit.
 * `essential`: scene cuts, at most one pause per 20 s. `learning`: also slide and code changes,
 * at most one per 10 s.
 */
export type SmartPauseMode = "off" | "essential" | "learning";
export const SMART_PAUSE_MODES: readonly SmartPauseMode[] = ["off", "essential", "learning"];

export interface NarrationSettings {
  /** Alt+Shift+D toggles it. Off: nothing is spoken and no live describe calls are made. */
  enabled: boolean;
  /** `tts`: `chrome.tts`; `screen-reader`: a polite ARIA live region the user's screen reader reads. */
  output: NarrationOutput;
  /** A `chrome.tts` voice name; empty to pick an available English voice, preferring Mark. */
  voiceName: string;
  /** Speech rate, 1.0–1.4. Faster speech fits more words into the same gap. */
  rate: number;
  ducking: boolean;
  /** Video volume multiplier while speaking, 0–1. */
  duckLevel: number;
  smartPause: SmartPauseMode;
}

export const DEFAULT_NARRATION_SETTINGS: NarrationSettings = {
  enabled: true,
  output: "tts",
  voiceName: "",
  rate: 1,
  ducking: true,
  duckLevel: 0.35,
  smartPause: "essential",
};

export const MIN_RATE = 1;
export const MAX_RATE = 1.4;

const clamp = (n: unknown, min: number, max: number, fallback: number) =>
  typeof n === "number" && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;

/** Fills in defaults and clamps out-of-range values from storage. */
export function normalizeNarrationSettings(value: unknown): NarrationSettings {
  const v = (value && typeof value === "object" ? value : {}) as Partial<
    Record<keyof NarrationSettings, unknown>
  >;
  const d = DEFAULT_NARRATION_SETTINGS;
  return {
    enabled: typeof v.enabled === "boolean" ? v.enabled : d.enabled,
    output: v.output === "screen-reader" || v.output === "tts" ? v.output : d.output,
    voiceName: typeof v.voiceName === "string" ? v.voiceName : d.voiceName,
    rate: clamp(v.rate, MIN_RATE, MAX_RATE, d.rate),
    ducking: typeof v.ducking === "boolean" ? v.ducking : d.ducking,
    duckLevel: clamp(v.duckLevel, 0, 1, d.duckLevel),
    smartPause: SMART_PAUSE_MODES.includes(v.smartPause as SmartPauseMode)
      ? (v.smartPause as SmartPauseMode)
      : d.smartPause,
  };
}
