import { defaultNarrationVoice, narrationVoices } from "@btl/core";
import type { TtsVoiceInfo } from "../messaging.ts";

export function extensionNarrationVoices<V extends TtsVoiceInfo>(voices: readonly V[]): V[] {
  const named = voices.filter((voice) => voice.voiceName);
  return narrationVoices(named, (voice) => voice.remote !== true).sort((a, b) =>
    a.voiceName.localeCompare(b.voiceName),
  );
}

export function extensionDefaultVoice<V extends TtsVoiceInfo>(voices: readonly V[]): V | undefined {
  return defaultNarrationVoice(voices, (voice) => voice.voiceName);
}
