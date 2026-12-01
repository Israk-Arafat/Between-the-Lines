import { describe, expect, it } from "vitest";
import {
  buildCueList,
  currentCueIndex,
  descriptionVtt,
  formatTime,
  formatUsd,
  panelStatus,
  shortcutKeys,
  spokenTime,
  talkOverStat,
  videoCost,
} from "../lib/panel/view.ts";
import { caption, description, logEntry, narration, result } from "./panel-fixtures.ts";

const base = { onVideoPage: true, enabled: true, now: 0 };

describe("panelStatus", () => {
  it("walks from loading captions through the cache check to describing", () => {
    expect(
      panelStatus({ ...base, caption: caption({ status: "waiting" }), description: null }).kind,
    ).toBe("loading-captions");
    expect(
      panelStatus({
        ...base,
        caption: caption(),
        description: description({ status: "checking-cache" }),
      }).kind,
    ).toBe("checking-cache");
    expect(panelStatus({ ...base, caption: caption(), description: description() })).toMatchObject({
      kind: "describing",
      label: "Describing",
    });
    expect(
      panelStatus({
        ...base,
        caption: caption(),
        description: description({ status: "complete", cache: "complete" }),
      }),
    ).toMatchObject({ kind: "cached", tone: "good" });
  });

  it("puts no video, off and API blocks ahead of progress", () => {
    expect(
      panelStatus({ ...base, onVideoPage: false, caption: null, description: null }).kind,
    ).toBe("no-video");
    expect(
      panelStatus({ ...base, enabled: false, caption: caption(), description: description() }).kind,
    ).toBe("off");
    expect(
      panelStatus({
        ...base,
        caption: caption({ status: "waiting" }),
        description: description({ status: "budget-exhausted" }),
      }).label,
    ).toBe("Budget exhausted");
    const limited = panelStatus({
      ...base,
      caption: caption(),
      description: description({
        status: "rate-limited",
        lastError: { code: "rate_limited", message: "slow down", retryAt: 90_000 },
      }),
    });
    expect(limited).toMatchObject({ kind: "rate-limited", tone: "warn" });
    expect(limited.detail).toContain("2 minutes");
    expect(
      panelStatus({
        ...base,
        caption: caption(),
        description: description(),
        apiStatus: { code: "budget_exhausted", message: "cap" },
      }).kind,
    ).toBe("budget-exhausted");
  });

  it("reports missing captions and errors", () => {
    expect(
      panelStatus({
        ...base,
        caption: caption({ status: "unavailable", source: "none", cues: [], gaps: [] }),
        description: description({ status: "no-captions" }),
      }).label,
    ).toBe("No captions found");
    const error = panelStatus({
      ...base,
      caption: caption(),
      description: description({
        status: "error",
        lastError: { code: "network", message: "Failed to fetch" },
      }),
    });
    expect(error).toMatchObject({ kind: "error", tone: "error" });
    expect(error.detail).toContain("Failed to fetch");
  });
});

describe("buildCueList", () => {
  it("interleaves descriptions, pending gaps and dialogue with narration outcomes", () => {
    const items = buildCueList(
      caption(),
      description({ pending: ["g10200"] }),
      narration({ log: [logEntry({ outcome: "skipped-late" }), logEntry({ outcome: "spoken" })] }),
    );
    expect(items.map((i) => i.kind)).toEqual(["dialogue", "description", "dialogue", "pending"]);
    expect(items[1]).toMatchObject({ gapId: "g2700", state: "spoken", source: "cache" });
    expect(items[3]).toMatchObject({ gapId: "g10200", start: 10.2, end: 20 });
  });

  it("marks the speaking cue, ignores repeats and can hide dialogue", () => {
    const items = buildCueList(
      caption(),
      description(),
      narration({
        speaking: { gapId: "g2700", text: "A robot arm rises.", repeat: false },
        log: [logEntry({ outcome: "interrupted", repeat: true })],
      }),
      { dialogue: false },
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: "description", state: "speaking" });

    const repeatOnly = buildCueList(
      caption(),
      description(),
      narration({ log: [logEntry({ outcome: "interrupted", repeat: true })] }),
      { dialogue: false },
    );
    expect(repeatOnly[0]).toMatchObject({ state: "upcoming" });
  });

  it("ignores narration from another video", () => {
    const items = buildCueList(
      null,
      description(),
      narration({ videoId: "other", log: [logEntry()] }),
    );
    expect(items[0]).toMatchObject({ state: "upcoming" });
  });

  it("lists smart pauses with their length, the cancelled ones and the one being said", () => {
    const paused = (at: number, extra = {}) =>
      logEntry({
        gapId: `p${at * 1000}`,
        text: "Slide: Results.",
        outcome: "paused-description",
        mediaTime: at,
        gapStart: at,
        gapEnd: at,
        at,
        ...extra,
      });
    const items = buildCueList(
      caption(),
      description(),
      narration({
        log: [
          paused(9, { pauseSeconds: 3.2, resumed: true }),
          paused(30, { pauseSeconds: 1.1, resumed: false, reason: "interaction" }),
        ],
        speaking: { gapId: "p50000", text: "Code: return x.", repeat: false, pause: true },
      }),
      { dialogue: false },
    );
    expect(items.map((i) => [i.start, i.kind === "description" && i.state])).toEqual([
      [2.7, "upcoming"],
      [9, "paused-description"],
      [30, "paused-description"],
      [50, "speaking"],
    ]);
    expect(items[1]).toMatchObject({ pause: { seconds: 3.2, cancelled: false } });
    expect(items[2]).toMatchObject({ pause: { seconds: 1.1, cancelled: true } });
    expect(items[3]).toMatchObject({ text: "Code: return x.", pause: { cancelled: false } });
  });
});

describe("currentCueIndex", () => {
  const items = buildCueList(caption(), description(), null);
  it("prefers a description playing now, then dialogue, then the last started", () => {
    expect(currentCueIndex(items, null)).toBe(-1);
    expect(currentCueIndex(items, 0.1)).toBe(-1);
    expect(currentCueIndex(items, 1)).toBe(0);
    expect(currentCueIndex(items, 3)).toBe(1);
    expect(currentCueIndex(items, 9)).toBe(2);
    expect(currentCueIndex(items, 30)).toBe(2);
  });
});

describe("videoCost", () => {
  it("sums this video's calls and reports a fully cached track as $0", () => {
    const cost = videoCost(description({ videoSpentUsd: 0.0001, calls: 2 }), [
      result({ costUsd: 0.0002, leadSeconds: 2 }),
      result({ costUsd: 0.0001, leadSeconds: -1 }),
      result({ costUsd: 0.0001, leadSeconds: 0, pauseCheck: true }),
      result({ videoId: "other", costUsd: 1 }),
    ]);
    expect(cost.spentUsd).toBeCloseTo(0.0004);
    expect(cost).toMatchObject({
      calls: 2,
      cachedCues: 1,
      fromCache: false,
      lastCallUsd: 0.0001,
      medianLeadSeconds: -1,
    });
    expect(videoCost(description({ cache: "complete", status: "complete" }), [])).toMatchObject({
      spentUsd: 0,
      fromCache: true,
    });
    expect(videoCost(null, [result()])).toMatchObject({ spentUsd: 0, calls: 0 });
  });
});

describe("talkOverStat", () => {
  it("is talk-over / measured, or null before anything was measured", () => {
    expect(talkOverStat(undefined)).toEqual({ talkOver: 0, measured: 0, rate: null });
    expect(talkOverStat({ ...narration().counts, measured: 10, talkOver: 1 }).rate).toBe(0.1);
  });
});

describe("descriptionVtt", () => {
  it("exports the cues with core toWebVtt, or null without cues", () => {
    expect(descriptionVtt(description())).toBe(
      "WEBVTT\n\ng2700\n00:00:02.700 --> 00:00:07.800\nA robot arm rises.\n",
    );
    expect(descriptionVtt(description({ cues: [] }))).toBeNull();
    expect(descriptionVtt(null)).toBeNull();
  });
});

describe("formatting", () => {
  it("formats times, money and shortcuts", () => {
    expect(formatTime(65.9)).toBe("1:05");
    expect(formatTime(3725)).toBe("1:02:05");
    expect(spokenTime(65)).toBe("1 minute 5 seconds");
    expect(spokenTime(0)).toBe("0 seconds");
    expect(formatUsd(0)).toBe("$0");
    expect(formatUsd(0.00033)).toBe("$0.00033");
    expect(formatUsd(0.0325)).toBe("$0.033");
    expect(shortcutKeys("Alt+Shift+L")).toEqual(["Alt", "Shift", "L"]);
    expect(shortcutKeys("")).toEqual([]);
  });
});
