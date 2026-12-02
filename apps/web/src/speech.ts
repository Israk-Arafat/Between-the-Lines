import { defaultNarrationVoice, narrationVoices } from "@btl/core";
import { type SpeechPort, speechSeconds } from "./lib/narrator.ts";

export interface VoiceOptions {
  voiceURI: string | null;
  rate: number;
}

const START_TIMEOUT_MS = 4000;
const voiceName = (voice: SpeechSynthesisVoice) => voice.name;

export function speechSupported(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

export function webNarrationVoices(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice[] {
  return narrationVoices(voices, (voice) => voice.localService);
}

export function webDefaultVoice(voices: readonly SpeechSynthesisVoice[]) {
  return defaultNarrationVoice(voices, voiceName);
}

/** Retry a failed start with an available voice, without repeating partially spoken cues. */
export function createVoicePort(
  getOptions: () => VoiceOptions,
  onResult?: (played: boolean) => void,
): SpeechPort {
  const failedVoices = new Set<string>();
  let cancelCurrent: (() => void) | undefined;

  return {
    speak(cue, onEnd) {
      cancelCurrent?.();
      const { voiceURI, rate } = getOptions();
      const synth = window.speechSynthesis;
      const voices = webNarrationVoices(synth.getVoices()).filter(
        (voice) => !failedVoices.has(voice.voiceURI),
      );
      const selected =
        voices.find((voice) => voice.voiceURI === voiceURI) ?? webDefaultVoice(voices);
      const fallback = webDefaultVoice(voices.filter((voice) => voice !== selected));
      const queue = selected ? [selected, fallback] : [undefined];
      const finishTimeoutMs = (cue.text.split(/\s+/).length / (2.5 * rate)) * 1000 + 4000;
      // Keep the active utterance alive until its events finish.
      let utterance: SpeechSynthesisUtterance | null = null;
      let timer: number | undefined;

      function clearAttempt() {
        window.clearTimeout(timer);
        if (!utterance) return;
        utterance.onstart = null;
        utterance.onend = null;
        utterance.onerror = null;
        utterance = null;
      }

      function finish(played: boolean) {
        clearAttempt();
        cancelCurrent = undefined;
        onEnd();
        onResult?.(played);
      }

      function attempt(voice: SpeechSynthesisVoice | undefined) {
        const next = new SpeechSynthesisUtterance(cue.text);
        let started = false;
        utterance = next;
        if (voice) next.voice = voice;
        next.lang = voice?.lang || "en-US";
        next.rate = rate;

        function fail(retry: boolean) {
          if (utterance !== next) return;
          clearAttempt();
          synth.cancel();
          if (retry && !started && voice) failedVoices.add(voice.voiceURI);
          if (retry && !started && queue.length) attempt(queue.shift());
          else finish(false);
        }

        next.onstart = () => {
          if (utterance !== next) return;
          started = true;
          window.clearTimeout(timer);
          timer = window.setTimeout(() => fail(false), finishTimeoutMs);
        };
        next.onend = () => {
          if (utterance === next) finish(true);
        };
        next.onerror = ({ error }) => {
          fail(!["not-allowed", "canceled", "interrupted"].includes(error));
        };
        timer = window.setTimeout(() => fail(true), START_TIMEOUT_MS);
        try {
          synth.speak(next);
        } catch {
          fail(true);
        }
      }

      cancelCurrent = () => {
        clearAttempt();
        cancelCurrent = undefined;
        synth.cancel();
      };
      attempt(queue.shift());
    },
    cancel() {
      cancelCurrent?.();
    },
  };
}

/** Send cues to an already-running screen reader through a persistent polite live region. */
export function createScreenReaderPort(announce: (text: string) => void): SpeechPort {
  let announcement: number | undefined;
  let hold: number | undefined;
  const cancel = () => {
    window.clearTimeout(announcement);
    window.clearTimeout(hold);
    announce("");
  };
  return {
    speak(cue, onEnd) {
      cancel();
      // A separate update lets assistive tech announce repeat requests for the same text.
      announcement = window.setTimeout(() => announce(cue.text), 75);
      hold = window.setTimeout(
        onEnd,
        Math.max(1.5, cue.end - cue.start, speechSeconds(cue.text)) * 1000,
      );
    },
    cancel,
  };
}
