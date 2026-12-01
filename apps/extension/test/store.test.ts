import { describe, expect, it } from "vitest";
import { type CaptionState, CaptionStore } from "../lib/captions/store.ts";

const ID = "dQw4w9WgXcQ";
const url = (params: string) => `https://www.youtube.com/api/timedtext?v=${ID}&fmt=json3&${params}`;
const json3 = (...events: Array<[number, number, string]>) =>
  JSON.stringify({
    events: events.map(([tStartMs, dDurationMs, utf8]) => ({
      tStartMs,
      dDurationMs,
      segs: [{ utf8 }],
    })),
  });

function setup() {
  const changes: Array<CaptionState | null> = [];
  const store = new CaptionStore(
    (s) => changes.push(s && structuredClone(s)),
    "en",
    () => 0,
  );
  return { store, changes };
}

describe("CaptionStore", () => {
  it("applies a capture that arrived before the video started and plans gaps", () => {
    const { store } = setup();
    expect(
      store.addTimedText(url("lang=en&kind=asr"), json3([0, 2000, "hi"], [6000, 1000, "bye"])),
    ).toBe(ID);
    store.startVideo(ID, { title: "T", duration: 10 });
    expect(store.state).toMatchObject({
      videoId: ID,
      source: "timedtext",
      status: "ready",
      track: { lang: "en", asr: true },
      gaps: [
        { id: "g2200", start: 2.2, end: 5.8, maxWords: 9 },
        { id: "g7200", start: 7.2, end: 9.8, maxWords: 6 },
      ],
    });
  });

  it("ignores empty 200s and keeps the better track", () => {
    const { store } = setup();
    store.startVideo(ID);
    expect(store.addTimedText(url("lang=en"), "")).toBeNull();
    expect(store.state?.source).toBe("none");

    store.addTimedText(url("lang=en"), json3([0, 1000, "manual"]));
    store.addTimedText(url("lang=en&kind=asr"), json3([0, 1000, "asr"]));
    expect(store.state?.cues[0]?.text).toBe("manual");
    expect(store.state?.track).toEqual({ lang: "en", asr: false });
  });

  it("uses transcript rows only until a timedtext track arrives", () => {
    const { store } = setup();
    store.startVideo(ID, { duration: 20 });
    expect(store.addTranscript(ID, [{ start: 0, text: "Hello" }])).toBe(true);
    expect(store.state).toMatchObject({
      source: "transcript-panel",
      gaps: [{ start: 1.2, end: 19.8 }],
    });

    store.addTimedText(url("lang=en"), json3([0, 1000, "Hello"]));
    expect(store.state?.source).toBe("timedtext");
    expect(store.addTranscript(ID, [{ start: 0, text: "Hello" }])).toBe(false);
  });

  it("resets per video, ignores other videos' captures and re-plans when duration is known", () => {
    const { store, changes } = setup();
    store.startVideo(ID);
    store.addTimedText(url("lang=en"), json3([0, 1000, "a"]));
    expect(store.state?.gaps).toEqual([]);
    store.updateMeta(ID, { duration: 5 });
    expect(store.state?.gaps).toEqual([{ id: "g1200", start: 1.2, end: 4.8, maxWords: 9 }]);

    store.startVideo("other_video");
    expect(store.state).toMatchObject({ videoId: "other_video", source: "none", cues: [] });
    store.clear();
    expect(store.state).toBeNull();
    expect(changes.at(-1)).toBeNull();
  });
});
