import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Ducker } from "../lib/narrate/ducker.ts";
import {
  type NarrationOutput,
  Narrator,
  type SpeechEvent,
  type SpeechPort,
  summarize,
  WATCHDOG_EXTRA_MS,
} from "../lib/narrate/narrator.ts";
import type { NarrationCue } from "../lib/narrate/timing.ts";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("Ducker", () => {
  it("lowers the volume while ducked and restores the exact previous value", () => {
    const media = { volume: 0.8 };
    const d = new Ducker(media, 0.35);
    d.duck(10_000);
    expect(media.volume).toBe(0.28);
    expect(d.ducked).toBe(true);
    d.duck(10_000); // a second duck keeps the original base
    d.restore();
    expect(media.volume).toBe(0.8);
    expect(d.ducked).toBe(false);
  });

  it("keeps a volume the user set while ducked", () => {
    const media = { volume: 0.8 };
    const d = new Ducker(media, 0.35);
    d.duck(10_000);
    media.volume = 0.5; // the user drags the slider mid-cue
    d.observe();
    d.duck(10_000); // the next utterance doesn't override it either
    expect(media.volume).toBe(0.5);
    d.restore();
    expect(media.volume).toBe(0.5);
  });

  it("notices a user change on restore even without a volumechange call", () => {
    const media = { volume: 1 };
    const d = new Ducker(media);
    d.duck(10_000);
    media.volume = 0.1;
    d.restore();
    expect(media.volume).toBe(0.1);
  });

  it("restores itself after the safety timeout", () => {
    const media = { volume: 0.9 };
    const d = new Ducker(media, 0.5);
    d.duck(3000);
    expect(media.volume).toBe(0.45);
    vi.advanceTimersByTime(2999);
    expect(media.volume).toBe(0.45);
    vi.advanceTimersByTime(1);
    expect(media.volume).toBe(0.9);
    expect(d.ducked).toBe(false);
  });

  it("re-ducking extends the safety timeout; restore cancels it", () => {
    const media = { volume: 1 };
    const d = new Ducker(media, 0.5);
    d.duck(1000);
    vi.advanceTimersByTime(800);
    d.duck(1000);
    vi.advanceTimersByTime(800);
    expect(media.volume).toBe(0.5);
    d.restore();
    media.volume = 0.7;
    vi.advanceTimersByTime(5000);
    expect(media.volume).toBe(0.7);
  });
});

const cue = (start: number, end: number, text = "A woman crosses the bridge."): NarrationCue => ({
  gapId: `g${start * 1000}`,
  start,
  end,
  text,
  priority: "essential",
  source: "cache",
});

function setup(output: NarrationOutput = "tts") {
  const media = { volume: 0.6 };
  const ducker = new Ducker(media, 0.35);
  const playback = { time: 0, playbackRate: 1 };
  const spoken: Array<{ text: string; emit: (e: SpeechEvent) => void }> = [];
  let cancels = 0;
  const port: SpeechPort = {
    speak: (u, onEvent) => spoken.push({ text: u.text, emit: onEvent }),
    cancel: () => {
      cancels++;
    },
  };
  const narrator = new Narrator({
    port: () => port,
    ducker: () => ducker,
    playback: () => playback,
    settings: () => ({ rate: 1, output }),
  });
  return { media, ducker, playback, spoken, narrator, cancels: () => cancels };
}

describe("Narrator", () => {
  it("ducks while speaking and logs the measured duration against the gap", () => {
    const { media, playback, spoken, narrator } = setup();
    playback.time = 10;
    narrator.speak(cue(10, 14));
    expect(media.volume).toBeCloseTo(0.21, 3);
    expect(narrator.speaking?.cue.gapId).toBe("g10000");
    spoken[0]?.emit({ type: "start" });
    vi.advanceTimersByTime(2100);
    playback.time = 12.1;
    spoken[0]?.emit({ type: "end", durationMs: 2050 });
    expect(media.volume).toBe(0.6);
    expect(narrator.speaking).toBeNull();
    expect(narrator.log).toHaveLength(1);
    expect(narrator.log[0]).toMatchObject({
      gapId: "g10000",
      outcome: "spoken",
      gapSeconds: 4,
      availableSeconds: 4.2,
      estimatedSeconds: 2,
      durationSeconds: 2.05,
      endMediaTime: 12.1,
      overrunSeconds: -1.9,
      talkOver: false,
    });
  });

  it("flags talk-over when speech ends past the gap's padding", () => {
    const { playback, spoken, narrator } = setup();
    playback.time = 10;
    narrator.speak(cue(10, 11.5));
    playback.time = 11.8;
    spoken[0]?.emit({ type: "end" });
    expect(narrator.log[0]).toMatchObject({ talkOver: true, overrunSeconds: 0.3 });
    expect(summarize(narrator.log)).toMatchObject({ spoken: 1, measured: 1, talkOver: 1 });
  });

  it("interrupts: cancels the port, restores the volume and ignores late events", () => {
    const { media, playback, spoken, narrator, cancels } = setup();
    playback.time = 10;
    narrator.speak(cue(10, 14));
    narrator.interrupt("seek");
    expect(cancels()).toBe(1);
    expect(media.volume).toBe(0.6);
    spoken[0]?.emit({ type: "end" });
    expect(narrator.log).toHaveLength(1);
    expect(narrator.log[0]).toMatchObject({ outcome: "interrupted", reason: "seek" });
    expect(narrator.log[0]?.talkOver).toBeUndefined();
    narrator.interrupt("pause"); // nothing speaking: no entry
    expect(narrator.log).toHaveLength(1);
  });

  it("repeats the last cue immediately, ducked, without counting it as talk-over", () => {
    const { media, playback, spoken, narrator } = setup();
    expect(narrator.repeat()).toBe(false);
    playback.time = 10;
    narrator.speak(cue(10, 14));
    playback.time = 12;
    spoken[0]?.emit({ type: "end" });
    playback.time = 30; // mid-dialogue
    expect(narrator.repeat()).toBe(true);
    expect(spoken).toHaveLength(2);
    expect(media.volume).toBeCloseTo(0.21, 3);
    spoken[1]?.emit({ type: "end" });
    expect(media.volume).toBe(0.6);
    expect(narrator.log[1]).toMatchObject({ repeat: true, outcome: "spoken" });
    expect(narrator.log[1]?.talkOver).toBeUndefined();
    expect(summarize(narrator.log)).toMatchObject({ spoken: 1, repeats: 1, talkOver: 0 });
  });

  it("a new utterance replaces the current one", () => {
    const { spoken, narrator } = setup();
    narrator.speak(cue(10, 14));
    narrator.speak(cue(20, 24));
    spoken[0]?.emit({ type: "end" }); // stale
    expect(narrator.speaking?.cue.gapId).toBe("g20000");
    expect(narrator.log.map((e) => `${e.gapId}:${e.outcome}:${e.reason}`)).toEqual([
      "g10000:interrupted:replaced",
    ]);
  });

  it("gives up after the watchdog if the end event never arrives", () => {
    const { media, narrator } = setup();
    narrator.speak(cue(10, 14)); // 5 words = 2 s estimate
    vi.advanceTimersByTime(2000 + WATCHDOG_EXTRA_MS);
    expect(narrator.speaking).toBeNull();
    expect(media.volume).toBe(0.6);
    expect(narrator.log[0]).toMatchObject({ outcome: "interrupted", reason: "timeout" });
  });

  it("logs TTS errors as interrupted", () => {
    const { spoken, narrator } = setup();
    narrator.speak(cue(10, 14));
    spoken[0]?.emit({ type: "error", error: "voice not found" });
    expect(narrator.log[0]).toMatchObject({
      outcome: "interrupted",
      reason: "error",
      error: "voice not found",
    });
  });

  it("logs skips and leaves screen-reader output out of talk-over", () => {
    const { playback, spoken, narrator } = setup("screen-reader");
    playback.time = 12;
    narrator.skip(cue(10, 14), "skipped-late");
    narrator.speak(cue(20, 21));
    playback.time = 22;
    spoken[0]?.emit({ type: "end" });
    expect(narrator.log.map((e) => e.outcome)).toEqual(["skipped-late", "spoken"]);
    expect(narrator.log[1]?.talkOver).toBeUndefined();
    expect(summarize(narrator.log)).toMatchObject({ skippedLate: 1, spoken: 1, measured: 0 });
  });
});
