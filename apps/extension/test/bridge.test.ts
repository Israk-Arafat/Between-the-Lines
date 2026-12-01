import { describe, expect, it } from "vitest";
import {
  BRIDGE_SOURCE,
  readIsolatedMessage,
  readMainMessage,
  toIsolated,
  toMain,
} from "../lib/captions/bridge.ts";

describe("bridge messages", () => {
  it("round-trips valid messages in each direction", () => {
    const captured = toIsolated({ type: "timedtext", url: "https://x/api/timedtext", body: "{}" });
    expect(readMainMessage(captured)).toEqual(captured.msg);

    const video = toIsolated({
      type: "video",
      videoId: "dQw4w9WgXcQ",
      title: "A video",
      duration: 212.5,
      tracks: [{ languageCode: "en", kind: "asr", vssId: "a.en", name: "English (auto)" }],
      captionsOn: false,
    });
    expect(readMainMessage(video)).toEqual(video.msg);

    const enable = toMain({
      type: "enable-captions",
      videoId: "dQw4w9WgXcQ",
      holdMs: 2500,
      method: "button",
    });
    expect(readIsolatedMessage(enable)).toEqual(enable.msg);
  });

  it("ignores messages for the other direction and foreign or malformed data", () => {
    const captured = toIsolated({ type: "transcript", url: "u", body: "b" });
    expect(readIsolatedMessage(captured)).toBeNull();
    expect(readMainMessage(toMain({ type: "sync" }))).toBeNull();

    expect(readMainMessage(null)).toBeNull();
    expect(readMainMessage("hello")).toBeNull();
    expect(readMainMessage({ ...captured, source: "someone-else" })).toBeNull();
    expect(readMainMessage({ ...captured, v: 2 })).toBeNull();
    expect(
      readMainMessage({ source: BRIDGE_SOURCE, v: 1, dir: "to-isolated", msg: [] }),
    ).toBeNull();
    expect(
      readMainMessage(toIsolated({ type: "timedtext", url: "u", body: 42 as never })),
    ).toBeNull();
    expect(readMainMessage({ ...captured, msg: { type: "unknown" } })).toBeNull();
  });

  it("rejects bad video ids, durations, tracks and statuses", () => {
    const base = {
      type: "video" as const,
      videoId: "dQw4w9WgXcQ",
      title: "t",
      duration: 10,
      tracks: [],
      captionsOn: true,
    };
    expect(readMainMessage(toIsolated(base))).not.toBeNull();
    expect(readMainMessage(toIsolated({ ...base, videoId: "../../x" }))).toBeNull();
    expect(readMainMessage(toIsolated({ ...base, duration: Number.NaN }))).toBeNull();
    expect(readMainMessage(toIsolated({ ...base, duration: -1 }))).toBeNull();
    expect(
      readMainMessage(toIsolated({ ...base, tracks: [{ languageCode: 5 as never }] })),
    ).toBeNull();
    expect(
      readMainMessage(
        toIsolated({ type: "enable-result", videoId: "dQw4w9WgXcQ", status: "nope" as never }),
      ),
    ).toBeNull();
  });

  it("clamps the caption hold time and defaults the enable method", () => {
    const msg = readIsolatedMessage(
      toMain({
        type: "enable-captions",
        videoId: "dQw4w9WgXcQ",
        holdMs: 1e9,
        method: "x" as never,
      }),
    );
    expect(msg).toEqual({
      type: "enable-captions",
      videoId: "dQw4w9WgXcQ",
      holdMs: 15_000,
      method: "api",
    });
  });
});
