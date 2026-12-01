import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Ducker } from "../lib/narrate/ducker.ts";
import {
  type NarrationOutput,
  Narrator,
  type SpeechEvent,
  summarize,
  WATCHDOG_EXTRA_MS,
} from "../lib/narrate/narrator.ts";
import {
  PAUSE_ANNOUNCEMENT,
  type PausablePlayer,
  PauseRunner,
  RESUME_DELAY_MS,
} from "../lib/narrate/pause-runner.ts";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

function setup(output: NarrationOutput = "tts") {
  const player: PausablePlayer & { paused: boolean; volume: number } = {
    paused: false,
    currentTime: 42,
    volume: 0.8,
    pause: vi.fn(() => {
      player.paused = true;
    }),
    play: vi.fn(() => {
      player.paused = false;
      return Promise.resolve();
    }),
  };
  const spoken: Array<{ text: string; emit: (e: SpeechEvent) => void }> = [];
  const announced: string[] = [];
  const narrator = new Narrator({
    port: () => ({
      speak: (u, onEvent) => spoken.push({ text: u.text, emit: onEvent }),
      cancel: () => {},
    }),
    ducker: () => new Ducker(player, 0.35),
    playback: () => ({ time: player.currentTime, playbackRate: 1 }),
    settings: () => ({ rate: 1, output }),
    now: Date.now,
  });
  const runner = new PauseRunner({
    player: () => player,
    speak: (cue, done) =>
      narrator.speak(cue, { pause: true, screenReaderPrefix: "Paused.", onDone: done }),
    stopSpeech: (reason) => narrator.interrupt(reason),
    announce: (text) => announced.push(text),
  });
  const text = "Slide: Step 2, dice the onions.";
  return { player, spoken, announced, narrator, runner, text };
}

describe("PauseRunner", () => {
  it("pauses, announces, speaks without ducking, then resumes and logs the pause", () => {
    const { player, spoken, announced, narrator, runner, text } = setup();
    expect(runner.start({ text })).toBe(true);
    expect(player.pause).toHaveBeenCalledOnce();
    expect(runner.onPauseEvent()).toBe(true); // our own pause event: narration ignores it
    expect(announced).toEqual([PAUSE_ANNOUNCEMENT]);
    expect(spoken[0]?.text).toBe(text);
    expect(player.volume).toBe(0.8);
    expect(narrator.speaking).toMatchObject({ pause: true, repeat: false });

    vi.advanceTimersByTime(2500);
    spoken[0]?.emit({ type: "end", durationMs: 2400 });
    expect(player.play).not.toHaveBeenCalled();
    vi.advanceTimersByTime(RESUME_DELAY_MS);
    expect(player.play).toHaveBeenCalledOnce();
    expect(runner.running).toBe(false);
    runner.onPlayEvent(); // our own resume: nothing to cancel

    expect(narrator.log).toHaveLength(1);
    expect(narrator.log[0]).toMatchObject({
      gapId: "p42000",
      outcome: "paused-description",
      durationSeconds: 2.4,
      pauseSeconds: 2.8,
      resumed: true,
    });
    expect(narrator.log[0]?.talkOver).toBeUndefined();
    expect(narrator.log[0]?.reason).toBeUndefined();
    expect(summarize(narrator.log)).toMatchObject({ pauses: 1, spoken: 0, measured: 0 });
    expect(narrator.lastCue?.text).toBe(text); // Alt+Shift+L can repeat it
  });

  it("says the announcement with the text on screen-reader output", () => {
    const { spoken, runner, text } = setup("screen-reader");
    runner.start({ text });
    expect(spoken[0]?.text).toBe(`Paused. ${text}`);
  });

  it("does nothing if the video isn't playing or a pause is running", () => {
    const { player, runner, text } = setup();
    runner.start({ text });
    expect(runner.start({ text })).toBe(false);
    const idle = setup();
    idle.player.paused = true;
    expect(idle.runner.start({ text })).toBe(false);
    expect(idle.player.pause).not.toHaveBeenCalled();
    expect(player.pause).toHaveBeenCalledOnce();
  });

  it.each([
    ["play", "interaction"],
    ["seek", "seek"],
    ["key", "interaction"],
  ] as const)("cancels on %s without resuming", (action, reason) => {
    const { player, spoken, narrator, runner, text } = setup();
    runner.start({ text });
    runner.onPauseEvent();
    vi.advanceTimersByTime(1000);
    if (action === "play") {
      player.paused = false;
      runner.onPlayEvent();
    } else if (action === "seek") runner.onSeek();
    else runner.onInteraction();
    expect(runner.running).toBe(false);
    spoken[0]?.emit({ type: "end" }); // late event from the cancelled utterance
    vi.advanceTimersByTime(5000);
    expect(player.play).not.toHaveBeenCalled();
    expect(narrator.log).toHaveLength(1);
    expect(narrator.log[0]).toMatchObject({
      outcome: "paused-description",
      reason,
      pauseSeconds: 1,
      resumed: false,
    });
  });

  it("doesn't resume if the viewer acts in the beat after the description", () => {
    const { player, spoken, narrator, runner, text } = setup();
    runner.start({ text });
    spoken[0]?.emit({ type: "end" });
    vi.advanceTimersByTime(100);
    runner.onInteraction();
    vi.advanceTimersByTime(RESUME_DELAY_MS);
    expect(player.play).not.toHaveBeenCalled();
    expect(narrator.log[0]).toMatchObject({ resumed: false });
    expect(narrator.log[0]?.reason).toBeUndefined();
  });

  it("resumes anyway when speech never reports its end (watchdog)", () => {
    const { player, narrator, runner, text } = setup();
    runner.start({ text });
    vi.advanceTimersByTime(60_000 + WATCHDOG_EXTRA_MS);
    expect(player.play).toHaveBeenCalledOnce();
    expect(narrator.log[0]).toMatchObject({ reason: "timeout", resumed: true });
  });

  it("a user pause later is not mistaken for ours", () => {
    const { runner, text } = setup();
    runner.start({ text });
    expect(runner.onPauseEvent()).toBe(true);
    expect(runner.onPauseEvent()).toBe(false);
    vi.advanceTimersByTime(5000);
    expect(runner.onPauseEvent()).toBe(false);
  });

  it("is not cut at dialogue: the video isn't moving", () => {
    const { narrator, runner, text } = setup();
    runner.start({ text });
    expect(narrator.enforceGapEnd(100)).toBe(false);
    expect(narrator.speaking?.pause).toBe(true);
  });
});
