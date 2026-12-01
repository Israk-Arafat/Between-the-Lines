import type { DescribeResponse, Gap, Track } from "@btl/core";
import { describe, expect, it } from "vitest";
import type { DescribeOutcome } from "../lib/describe/api.ts";
import {
  type CaptionInput,
  DescriptionSession,
  type DescriptionState,
  type Keyframe,
} from "../lib/describe/session.ts";

const ID = "dQw4w9WgXcQ";
const gap = (start: number, end: number, maxWords = 6): Gap => ({
  id: `g${Math.round(start * 1000)}`,
  start,
  end,
  maxWords,
});
const kf = (timestamp: number): Keyframe => ({
  timestamp,
  kind: "cut",
  score: 1,
  image: `data:image/jpeg;base64,${timestamp}`,
});
const captions = (gaps: Gap[], videoId = ID): CaptionInput => ({ videoId, gaps, status: "ready" });
const ok = (cues: Array<[string, string]>, costUsd = 0.0003): DescribeOutcome => ({
  ok: true,
  latencyMs: 1800,
  response: {
    cues: cues.map(([gapId, text]) => ({ gapId, start: 0, end: 1, text, priority: "essential" })),
    registry: [{ key: "setting", value: "kitchen" }],
    pause: { needed: false, afterFrame: -1, text: "" },
    usage: { inputTokens: 2000, cachedTokens: 1500, outputTokens: 200 },
    costUsd,
  } satisfies DescribeResponse,
});
const track = (status: Track["status"], cues: Track["cues"], videoId = ID): Track => ({
  videoId,
  mode: "essential",
  pipelineVersion: "v1",
  status,
  cues,
  costUsd: 0.001,
  updatedAt: "2026-12-01T00:00:00Z",
});

function setup(gaps = [gap(10, 14), gap(30, 34)]) {
  let clock = 1_000_000;
  const states: Array<DescriptionState | null> = [];
  const session = new DescriptionSession(
    (s) => states.push(s && structuredClone(s)),
    () => clock,
  );
  const epoch = session.start(ID, "essential");
  session.setCaptions(captions(gaps));
  return {
    session,
    epoch,
    states,
    advance: (ms: number) => {
      clock += ms;
    },
  };
}

describe("DescriptionSession", () => {
  it("waits for the track cache before describing", () => {
    const { session, epoch } = setup();
    session.addKeyframe(kf(5));
    expect(session.state?.status).toBe("checking-cache");
    expect(session.plan(7, 1)).toBeNull();
    session.applyTrack(ID, epoch, { ok: true, track: null });
    expect(session.state?.status).toBe("live");
    expect(session.plan(7, 1)?.ticket.gapIds).toEqual(["g10000"]);
  });

  it("skips live describing entirely for a complete cached track", () => {
    const { session, epoch } = setup();
    session.applyTrack(ID, epoch, {
      ok: true,
      track: track("complete", [{ id: "g10000", start: 10, end: 14, text: "A door opens." }]),
    });
    session.addKeyframe(kf(25));
    expect(session.state?.status).toBe("complete");
    expect(session.state?.cues).toMatchObject([{ gapId: "g10000", source: "cache" }]);
    expect(session.plan(27, 1)).toBeNull();
  });

  it("merges a partial cached track and only describes the remaining gaps", () => {
    const { session, epoch } = setup([gap(10, 14), gap(20, 24), gap(30, 34)]);
    session.applyTrack(ID, epoch, {
      ok: true,
      track: track("partial", [
        { id: "g10000", start: 10, end: 14, text: "A door opens.", priority: "essential" },
        // Planned from another caption track: different id, overlapping time.
        { id: "g19900", start: 19.9, end: 23, text: "Rain falls." },
      ]),
    });
    expect(session.state?.cache).toBe("partial");
    session.addKeyframe(kf(5));
    expect(session.plan(8, 1)).toBeNull();
    expect(session.plan(17, 1)).toBeNull();
    session.addKeyframe(kf(26));
    expect(session.plan(27, 1)?.ticket.gapIds).toEqual(["g30000"]);
    expect(session.context.recentCues).toEqual(["A door opens.", "Rain falls."]);
  });

  it("ignores a cache response for an earlier video or mode", () => {
    const { session, epoch } = setup();
    session.start(ID, "cinematic");
    expect(session.applyTrack(ID, epoch, { ok: true, track: track("complete", []) })).toBe(false);
    expect(session.state?.status).toBe("checking-cache");
  });

  it("describes when the cache is unreachable", () => {
    const { session, epoch } = setup();
    session.applyTrack(ID, epoch, { ok: false, error: { code: "network", message: "offline" } });
    expect(session.state?.status).toBe("live");
  });

  it("keeps one request in flight and carries cues, registry and spend forward", () => {
    const { session, epoch } = setup([gap(10, 14), gap(14.5, 18), gap(30, 34)]);
    session.applyTrack(ID, epoch, { ok: true, track: null });
    session.addKeyframe(kf(5));
    const planned = session.plan(7, 1);
    expect(planned?.ticket.gapIds).toEqual(["g10000", "g14500"]);
    expect(session.state?.pending).toEqual(["g10000", "g14500"]);
    session.addKeyframe(kf(26));
    expect(session.plan(27, 1)).toBeNull();

    if (!planned) throw new Error("expected a call");
    expect(session.resolve(planned.ticket, ok([["g10000", "A chef chops onions."]]))).toBe(true);
    const state = session.state;
    expect(state?.pending).toEqual([]);
    expect(state?.cues.map((c) => [c.gapId, c.source])).toEqual([["g10000", "live"]]);
    expect(state?.spentUsd).toBeCloseTo(0.0003);
    expect(state?.videoSpentUsd).toBeCloseTo(0.0003);
    expect(state?.lastLatencyMs).toBe(1800);
    expect(session.context.registry).toEqual([{ key: "setting", value: "kitchen" }]);
    expect(session.context.recentCues).toEqual(["A chef chops onions."]);
    // g14500 got no cue but is done; next is g30000 with only the new keyframe.
    const after = session.plan(27, 1);
    expect(after?.ticket.gapIds).toEqual(["g30000"]);
    expect(after?.call.keyframes.map((k) => k.timestamp)).toEqual([26]);
  });

  it("rejects stale responses for another video or session", () => {
    const { session, epoch } = setup();
    session.applyTrack(ID, epoch, { ok: true, track: null });
    session.addKeyframe(kf(5));
    const planned = session.plan(7, 1);
    if (!planned) throw new Error("expected a call");
    const epoch2 = session.start("otherVideo1", "essential");
    session.setCaptions(captions([gap(10, 14)], "otherVideo1"));
    session.applyTrack("otherVideo1", epoch2, { ok: true, track: null });
    expect(session.resolve(planned.ticket, ok([["g10000", "Old video cue."]]))).toBe(false);
    expect(session.state?.cues).toEqual([]);
    expect(session.state?.spentUsd).toBe(0);
  });

  it("re-plans from the new position after a seek without re-describing done gaps", () => {
    const { session, epoch } = setup([gap(10, 14), gap(40, 44), gap(60, 64)]);
    session.applyTrack(ID, epoch, { ok: true, track: null });
    session.addKeyframe(kf(5));
    const first = session.plan(7, 1);
    if (!first) throw new Error("expected a call");
    session.resolve(first.ticket, ok([["g10000", "A door opens."]]));

    // Seek forward past g40000: old keyframes are dropped; nothing to send until new ones arrive.
    session.seek();
    expect(session.bufferedKeyframes).toEqual([]);
    expect(session.plan(57, 1)).toBeNull();
    session.addKeyframe(kf(57));
    expect(session.plan(57, 1)?.ticket.gapIds).toEqual(["g60000"]);
  });

  it("does not re-describe a done gap after seeking back", () => {
    const { session, epoch } = setup([gap(10, 14), gap(40, 44)]);
    session.applyTrack(ID, epoch, { ok: true, track: null });
    session.addKeyframe(kf(5));
    const first = session.plan(7, 1);
    if (!first) throw new Error("expected a call");
    session.resolve(first.ticket, ok([["g10000", "A door opens."]]));
    session.seek();
    session.addKeyframe(kf(3));
    expect(session.plan(8, 1)).toBeNull();
    expect(session.plan(37, 1)?.ticket.gapIds).toEqual(["g40000"]);
  });

  it("backs off on 429 and retries the same gaps afterwards", () => {
    const { session, epoch, advance } = setup();
    session.applyTrack(ID, epoch, { ok: true, track: null });
    session.addKeyframe(kf(5));
    const planned = session.plan(7, 1);
    if (!planned) throw new Error("expected a call");
    session.resolve(planned.ticket, {
      ok: false,
      error: { code: "rate_limited", httpStatus: 429, message: "slow down", retryAt: 1_060_000 },
    });
    expect(session.state?.status).toBe("rate-limited");
    expect(session.plan(7.5, 1)).toBeNull();
    advance(60_000);
    session.tick();
    expect(session.state?.status).toBe("live");
    // The failed call's frames are sent again.
    expect(session.plan(8, 1)?.call.keyframes.map((k) => k.timestamp)).toEqual([5]);
  });

  it("stops describing when the budget is exhausted", () => {
    const { session, epoch } = setup();
    session.applyTrack(ID, epoch, { ok: true, track: null });
    session.addKeyframe(kf(5));
    const planned = session.plan(7, 1);
    if (!planned) throw new Error("expected a call");
    session.resolve(planned.ticket, {
      ok: false,
      error: { code: "budget_exhausted", httpStatus: 402, message: "cap", retryAt: 1_600_000 },
    });
    expect(session.state?.status).toBe("budget-exhausted");
    expect(session.state?.lastError?.code).toBe("budget_exhausted");
    session.addKeyframe(kf(26));
    expect(session.plan(27, 1)).toBeNull();
  });

  it("retries a gap once after a 5xx, then gives up on it", () => {
    const { session, epoch } = setup();
    session.applyTrack(ID, epoch, { ok: true, track: null });
    session.addKeyframe(kf(5));
    const fail: DescribeOutcome = {
      ok: false,
      error: { code: "upstream", httpStatus: 504, message: "timeout" },
    };
    const a = session.plan(7, 1);
    if (!a) throw new Error("expected a call");
    session.resolve(a.ticket, fail);
    expect(session.state?.status).toBe("error");
    const b = session.plan(7.5, 1);
    expect(b?.ticket.gapIds).toEqual(["g10000"]);
    if (!b) throw new Error("expected a retry");
    session.resolve(b.ticket, fail);
    expect(session.plan(8, 1)).toBeNull();
  });

  it("reports missing captions", () => {
    const { session, epoch } = setup([]);
    session.applyTrack(ID, epoch, { ok: true, track: null });
    expect(session.state?.status).toBe("waiting-captions");
    session.setCaptions({ videoId: ID, gaps: [], status: "unavailable" });
    expect(session.state?.status).toBe("no-captions");
  });

  it("bounds the keyframe ring buffer", () => {
    const { session } = setup();
    for (let t = 0; t < 40; t++) session.addKeyframe(kf(t));
    expect(session.bufferedKeyframes).toHaveLength(24);
    expect(session.bufferedKeyframes[0]?.timestamp).toBe(16);
  });

  it("accounts smart pause checks and honours backoffs and the $0 cached track", () => {
    const { session, epoch } = setup();
    expect(session.beginPauseCheck()).toBeNull(); // cache lookup still running
    session.applyTrack(ID, epoch, { ok: true, track: null });
    const ticket = session.beginPauseCheck();
    if (!ticket) throw new Error("expected a check");
    expect(session.resolvePauseCheck(ticket, ok([], 0.0002))).toBe(true);
    expect(session.state).toMatchObject({ calls: 1, videoSpentUsd: 0.0002, cues: [] });

    const blocked = session.beginPauseCheck();
    if (!blocked) throw new Error("expected a check");
    session.resolvePauseCheck(blocked, {
      ok: false,
      error: { code: "rate_limited", httpStatus: 429, message: "slow down", retryAt: 1_060_000 },
    });
    expect(session.state?.status).toBe("rate-limited");
    expect(session.beginPauseCheck()).toBeNull();

    session.start("other", "essential");
    expect(session.resolvePauseCheck(ticket, ok([]))).toBe(false); // stale

    const cached = setup();
    cached.session.applyTrack(ID, cached.epoch, { ok: true, track: track("complete", []) });
    expect(cached.session.beginPauseCheck()).toBeNull();
  });
});
