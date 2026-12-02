import { useCallback, useEffect, useState } from "react";
import { webNarrationVoices } from "./speech.ts";

export type OutputMode = "voice" | "screen-reader";

export interface Settings {
  descriptions: boolean;
  captions: boolean;
  output: OutputMode;
  voiceURI: string | null;
  rate: number;
  ducking: boolean;
  /** Pause the video while a description that needs more time than its window is spoken. */
  extendedPauses: boolean;
  singleKeyShortcuts: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  descriptions: true,
  captions: true,
  output: "voice",
  voiceURI: null,
  rate: 1.1,
  ducking: true,
  extendedPauses: true,
  singleKeyShortcuts: true,
};

export const MIN_RATE = 1;
export const MAX_RATE = 1.4;

const KEY = "btl.settings.v1";

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) };
    parsed.rate = Math.min(MAX_RATE, Math.max(MIN_RATE, Number(parsed.rate) || 1));
    return parsed;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function useSettings() {
  const [settings, setSettings] = useState<Settings>(load);

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(settings));
    } catch {
      // Private mode or storage disabled: settings just don't persist.
    }
  }, [settings]);

  const update = useCallback((patch: Partial<Settings>) => {
    setSettings((s) => ({ ...s, ...patch }));
  }, []);

  return [settings, update] as const;
}

/** Refreshes the voice choices when the browser finishes loading its voice list. */
export function useVoices(): SpeechSynthesisVoice[] {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  useEffect(() => {
    if (!("speechSynthesis" in window)) return;
    const synth = window.speechSynthesis;
    const refresh = () => setVoices(webNarrationVoices(synth.getVoices()));
    refresh();
    synth.addEventListener("voiceschanged", refresh);
    return () => synth.removeEventListener("voiceschanged", refresh);
  }, []);
  return voices;
}

export function usePrefersReducedMotion(): boolean {
  const query = "(prefers-reduced-motion: reduce)";
  const [reduced, setReduced] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mql = window.matchMedia(query);
    const onChange = () => setReduced(mql.matches);
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, []);
  return reduced;
}
