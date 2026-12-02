import { describe, expect, it } from "vitest";
import {
  Ducker,
  Narrator,
  needsExtendedPause,
  type SpeechPort,
  type SpokenCue,
} from "../src/lib/narrator.ts";

describe("Ducker", () => {
  it("lowers to 35% and restores the original volume", () => {
    const media = { volume: 0.8 };
    const d = new Ducker(media);
    d.duck();
    expect(media.volume).toBeCloseTo(0.28);
    expect(d.ducked).toBe(true);
    d.restore();
    expect(media.volume).toBe(0.8);
    expect(d.ducked).toBe(false);
  });

  it("does not compound when ducked twice", () => {
    const media = { volume: 1 };
    const d = new Ducker(media);
    d.duck();
    d.duck();
    expect(media.volume).toBeCloseTo(0.35);
    d.restore();
    expect(media.volume).toBe(1);
  });

  it("keeps a volume the viewer set while ducked", () => {
    const media = { volume: 1 };
    const d = new Ducker(media);
    d.duck();
    media.volume = 0.6;
    d.restore();
    expect(media.volume).toBe(0.6);
  });

  it("does nothing when disabled", () => {
    const media = { volume: 0.5 };
    const d = new Ducker(media, { enabled: false });
    d.duck();
    expect(media.volume).toBe(0.5);
    d.restore();
    expect(media.volume).toBe(0.5);
  });
});

function fakePort() {
  const log: string[] = [];
  const pending: Array<() => void> = [];
  const port: SpeechPort = {
    speak(cue, onEnd) {
      log.push(`speak:${cue.text}`);
      pending.push(onEnd);
    },
    cancel() {
      log.push("cancel");
    },
  };
  return { port, log, pending };
}

const cue = (text: string): SpokenCue => ({ text, start: 0, end: 2 });

describe("Narrator", () => {
  it("ducks while speaking and restores on end", () => {
    const media = { volume: 1 };
    const { port, pending } = fakePort();
    const n = new Narrator(port, new Ducker(media));
    n.say(cue("one"));
    expect(n.speaking).toBe(true);
    expect(media.volume).toBeCloseTo(0.35);
    pending[0]?.();
    expect(n.speaking).toBe(false);
    expect(media.volume).toBe(1);
  });

  it("cancels the previous cue so two never overlap", () => {
    const media = { volume: 1 };
    const { port, log, pending } = fakePort();
    const n = new Narrator(port, new Ducker(media));
    n.say(cue("one"));
    n.say(cue("two"));
    expect(log).toEqual(["speak:one", "cancel", "speak:two"]);
    // The cancelled utterance's late end event must not restore volume mid-cue.
    pending[0]?.();
    expect(n.speaking).toBe(true);
    expect(media.volume).toBeCloseTo(0.35);
    pending[1]?.();
    expect(media.volume).toBe(1);
  });

  it("repeats the last cue", () => {
    const { port, log, pending } = fakePort();
    const n = new Narrator(port, new Ducker({ volume: 1 }));
    expect(n.repeat()).toBe(false);
    n.say(cue("one"));
    pending[0]?.();
    expect(n.repeat()).toBe(true);
    expect(log).toEqual(["speak:one", "speak:one"]);
  });

  it("stop cancels speech and restores volume", () => {
    const media = { volume: 0.9 };
    const { port, log } = fakePort();
    const n = new Narrator(port, new Ducker(media));
    n.say(cue("one"));
    n.stop();
    expect(log).toEqual(["speak:one", "cancel"]);
    expect(n.speaking).toBe(false);
    expect(media.volume).toBe(0.9);
  });
});

describe("extended description", () => {
  it("calls the caller back when a cue ends, but not when it is cut short", () => {
    const { port, pending } = fakePort();
    const n = new Narrator(port, new Ducker({ volume: 1 }));
    const ended: string[] = [];
    n.say(cue("one"), () => ended.push("one"));
    n.say(cue("two"), () => ended.push("two"));
    pending[0]?.();
    pending[1]?.();
    n.say(cue("three"), () => ended.push("three"));
    n.stop();
    pending[2]?.();
    expect(ended).toEqual(["two"]);
  });

  it("pauses only for a cue clearly longer than its window", () => {
    const twelveWords = "The Outliner panel on the right lists every object in the scene.";
    expect(needsExtendedPause({ text: twelveWords, start: 10, end: 10.3 })).toBe(true);
    // 4.8 s of speech in a 4.4 s window still fits within the tolerance.
    expect(needsExtendedPause({ text: twelveWords, start: 10, end: 14.4 })).toBe(false);
    expect(needsExtendedPause({ text: twelveWords, start: 10, end: 13 }, 1.4)).toBe(false);
  });
});
