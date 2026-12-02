import { defaultNarrationVoice, narrationVoices } from "@btl/core";
import type { TtsVoiceInfo } from "../messaging.ts";

export function extensionNarrationVoices(voices: readonly TtsVoiceInfo[]): TtsVoiceInfo[] {
  const named = voices.filter((voice) => voice.voiceName);
  return narrationVoices(named, (voice) => voice.remote !== true).sort((a, b) =>
    a.voiceName.localeCompare(b.voiceName),
  );
}

export function extensionDefaultVoice(voices: readonly TtsVoiceInfo[]) {
  return defaultNarrationVoice(voices, (voice) => voice.voiceName);
}
