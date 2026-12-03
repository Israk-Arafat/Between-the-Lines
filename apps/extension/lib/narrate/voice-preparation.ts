import { extensionDefaultVoice, extensionNarrationVoices } from "./voices.ts";

type SpeechEngine = Pick<typeof browser.tts, "getVoices" | "isSpeaking" | "speak">;

/** Avoid a fresh voice enumeration or cold OS synthesizer when a known cue comes due. */
export function createVoicePreparation(engine: SpeechEngine, isNarrating: () => boolean) {
  let voices: ReturnType<typeof loadVoices> | undefined;
  let lastUse: { voiceName: string; at: number } | undefined;

  async function loadVoices() {
    return extensionNarrationVoices(
      (await engine.getVoices()).map((voice) => ({
        voiceName: voice.voiceName ?? "",
        lang: voice.lang,
        remote: voice.remote,
        native: !voice.extensionId && !voice.remote,
      })),
    );
  }

  function readVoices() {
    if (voices) return voices;
    const loading = loadVoices();
    voices = loading;
    const clear = () => {
      if (voices === loading) voices = undefined;
    };
    void loading.then((list) => {
      // Chrome may initially return an empty list while the OS voices load.
      if (!list.length) clear();
    }, clear);
    return loading;
  }

  function noteVoiceUsed(voiceName: string | undefined) {
    if (voiceName) lastUse = { voiceName, at: Date.now() };
  }

  return {
    readVoices,
    noteVoiceUsed,
    invalidateVoices() {
      voices = undefined;
      lastUse = undefined;
    },
    async prepare(preferred: string, failed: ReadonlySet<string>) {
      const available = (await readVoices()).filter((voice) => !failed.has(voice.voiceName));
      const voice =
        available.find((voice) => voice.voiceName === preferred) ??
        extensionDefaultVoice(available);
      if (!voice?.native || isNarrating()) return;
      const recentlyUsed = () =>
        lastUse?.voiceName === voice.voiceName && Date.now() - lastUse.at < 12_000;
      if (recentlyUsed() || (await engine.isSpeaking()) || isNarrating() || recentlyUsed()) return;
      noteVoiceUsed(voice.voiceName);
      // A native voice honors the mute. Enqueuing avoids cutting off other Chrome speech.
      await engine.speak("Ready.", { voiceName: voice.voiceName, volume: 0, enqueue: true });
    },
  };
}
