import { expect, it, vi } from "vitest";
import { createVoicePreparation } from "../lib/narrate/voice-preparation.ts";

function setup() {
  const engine = {
    getVoices: vi.fn(async () => [
      { voiceName: "Microsoft Mark", lang: "en-US", remote: false },
      { voiceName: "Third-party voice", lang: "en-US", remote: false, extensionId: "other" },
    ]),
    isSpeaking: vi.fn(async () => false),
    speak: vi.fn(async () => {}),
  };
  const isNarrating = vi.fn(() => false);
  return { engine, isNarrating, preparation: createVoicePreparation(engine, isNarrating) };
}

it("prepares the native default silently and reuses the loaded voice list", async () => {
  const { engine, preparation } = setup();
  await Promise.all([preparation.readVoices(), preparation.prepare("", new Set())]);
  await preparation.prepare("", new Set());
  expect(engine.getVoices).toHaveBeenCalledTimes(1);
  expect(engine.speak).toHaveBeenCalledExactlyOnceWith("Ready.", {
    voiceName: "Microsoft Mark",
    volume: 0,
    enqueue: true,
  });
});

it("keeps speech preparation out of an active utterance and third-party engines", async () => {
  const { engine, isNarrating, preparation } = setup();
  await preparation.prepare("Third-party voice", new Set());
  isNarrating.mockReturnValue(true);
  await preparation.prepare("", new Set());
  isNarrating.mockReturnValue(false);
  engine.isSpeaking.mockResolvedValue(true);
  await preparation.prepare("", new Set());
  expect(engine.speak).not.toHaveBeenCalled();
});

it("retries empty discovery and refreshes when the voice list changes", async () => {
  const { engine, preparation } = setup();
  engine.getVoices.mockResolvedValueOnce([]);
  expect(await preparation.readVoices()).toEqual([]);
  expect(await preparation.readVoices()).toHaveLength(2);
  preparation.invalidateVoices();
  await preparation.readVoices();
  expect(engine.getVoices).toHaveBeenCalledTimes(3);
});
