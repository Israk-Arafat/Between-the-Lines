import type { SpeechPort, SpokenCue } from "./lib/narrator.ts";

export interface VoiceOptions {
  voiceURI: string | null;
  rate: number;
}

export function speechSupported(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

/** Speaks with the browser's built-in voice (Web Speech API). */
export function createVoicePort(getOptions: () => VoiceOptions): SpeechPort {
  // Holding the utterance avoids Chrome garbage-collecting it before `end` fires.
  let utterance: SpeechSynthesisUtterance | null = null;
  let watchdog: number | undefined;

  return {
    speak(cue, onEnd) {
      const { voiceURI, rate } = getOptions();
      const synth = window.speechSynthesis;
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        window.clearTimeout(watchdog);
        onEnd();
      };
      const u = new SpeechSynthesisUtterance(cue.text);
      const voice = synth.getVoices().find((v) => v.voiceURI === voiceURI);
      if (voice) u.voice = voice;
      u.lang = voice?.lang ?? "en-US";
      u.rate = rate;
      u.onend = finish;
      u.onerror = finish;
      utterance = u;
      synth.speak(u);
      // Some engines never fire `end`; restore the volume after a generous estimate.
      const words = cue.text.split(/\s+/).length;
      watchdog = window.setTimeout(finish, (words / (2.5 * rate)) * 1000 + 4000);
    },
    cancel() {
      window.clearTimeout(watchdog);
      if (utterance) {
        // The narrator has moved on; this utterance's late events must not fire.
        utterance.onend = null;
        utterance.onerror = null;
        utterance = null;
      }
      window.speechSynthesis.cancel();
    },
  };
}

/**
 * Hands cues to the viewer's own screen reader through a polite live region. The screen reader
 * decides voice and speed; the video stays ducked for the cue's gap.
 */
export function createScreenReaderPort(announce: (text: string) => void): SpeechPort {
  let timer: number | undefined;
  return {
    speak(cue: SpokenCue, onEnd) {
      announce(cue.text);
      const seconds = Math.max(1.5, cue.end - cue.start);
      timer = window.setTimeout(onEnd, seconds * 1000);
    },
    cancel() {
      window.clearTimeout(timer);
    },
  };
}
