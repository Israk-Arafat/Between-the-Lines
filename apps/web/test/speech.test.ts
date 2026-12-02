// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createScreenReaderPort, createVoicePort, webNarrationVoices } from "../src/speech.ts";

function voice(name: string, localService = true, isDefault = false): SpeechSynthesisVoice {
  return { voiceURI: name, name, lang: "en-US", localService, default: isDefault };
}

class Utterance {
  voice?: SpeechSynthesisVoice;
  onstart?: () => void;
  onend?: () => void;
  onerror?: (event: { error: string }) => void;
  constructor(readonly text: string) {}
}

const mark = voice("Microsoft Mark - English (United States)");
const david = voice("Microsoft David", true, true);
const online = voice("Online English", false);
const cue = { text: "A light turns on.", start: 0, end: 3 };

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function setup() {
  const utterances: Utterance[] = [];
  const synth = {
    getVoices: () => [david, online, mark],
    speak: (value: Utterance) => utterances.push(value),
    cancel: vi.fn(),
  };
  vi.stubGlobal("speechSynthesis", synth);
  vi.stubGlobal("SpeechSynthesisUtterance", Utterance);
  return { synth, utterances };
}

describe("web speech output", () => {
  it("offers on-device voices and uses Mark automatically", () => {
    const { synth, utterances } = setup();
    expect(webNarrationVoices(synth.getVoices())).toEqual([david, mark]);
    createVoicePort(() => ({ voiceURI: null, rate: 1 })).speak(cue, vi.fn());
    expect(utterances[0]?.voice).toBe(mark);
  });

  it("honors a selection and falls back from an engine error or missing start event", () => {
    const { utterances } = setup();
    const ended = vi.fn();
    const result = vi.fn();
    const port = createVoicePort(() => ({ voiceURI: david.voiceURI, rate: 1 }), result);
    port.speak(cue, ended);
    expect(utterances[0]?.voice).toBe(david);
    utterances[0]?.onerror?.({ error: "voice-unavailable" });
    expect(utterances[1]?.voice).toBe(mark);
    utterances[1]?.onstart?.();
    utterances[1]?.onend?.();
    expect(ended).toHaveBeenCalledTimes(1);
    expect(result).toHaveBeenCalledWith(true);

    port.speak(cue, ended);
    expect(utterances[2]?.voice).toBe(mark);
    vi.advanceTimersByTime(4000);
    expect(utterances).toHaveLength(4);
    port.cancel();
    vi.runAllTimers();
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it("does not repeat a description that already started speaking", () => {
    const { utterances } = setup();
    const result = vi.fn();
    const port = createVoicePort(() => ({ voiceURI: null, rate: 1 }), result);
    port.speak(cue, vi.fn());
    utterances[0]?.onstart?.();
    utterances[0]?.onerror?.({ error: "synthesis-failed" });
    expect(utterances).toHaveLength(1);
    expect(result).toHaveBeenCalledWith(false);
  });

  it("announces repeated cues and drops a queued cue when cancelled", () => {
    const announce = vi.fn();
    const port = createScreenReaderPort(announce);
    port.speak(cue, vi.fn());
    vi.advanceTimersByTime(75);
    port.speak(cue, vi.fn());
    vi.advanceTimersByTime(75);
    port.speak(cue, vi.fn());
    port.cancel();
    vi.runAllTimers();
    expect(announce.mock.calls.filter(([text]) => text)).toEqual([[cue.text], [cue.text]]);
  });
});
