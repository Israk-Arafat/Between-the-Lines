interface LanguageVoice {
  lang?: string;
  default?: boolean;
}

/** Prefer English for the app's tracks and avoid network voices when on-device voices exist. */
export function narrationVoices<V extends LanguageVoice>(
  voices: readonly V[],
  isLocal: (voice: V) => boolean,
): V[] {
  const english = voices.filter((voice) => /^en(?:[-_]|$)/i.test(voice.lang ?? ""));
  const eligible = english.length ? english : voices;
  const local = eligible.filter(isLocal);
  return local.length ? local : [...eligible];
}

export function defaultNarrationVoice<V extends LanguageVoice>(
  voices: readonly V[],
  name: (voice: V) => string,
): V | undefined {
  return (
    voices.find((voice) => /^Microsoft Mark\b/i.test(name(voice))) ??
    voices.find((voice) => voice.default) ??
    voices.find((voice) => /^en-US$/i.test(voice.lang ?? "")) ??
    voices[0]
  );
}

export const NARRATION_TEST_TEXT = "This is a test of audio description.";
