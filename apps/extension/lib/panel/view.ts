import { toWebVtt } from "@btl/core";
import type { CaptionState } from "../captions/store.ts";
import type { ApiError } from "../describe/api.ts";
import type { DescriptionCue, DescriptionState } from "../describe/session.ts";
import type { DescribeResultEvent } from "../messaging.ts";
import type { NarrationCounts, NarrationOutcome, NarrationState } from "../narrate/narrator.ts";

/** Pure derivations for the side panel, kept out of React so they are easy to test. */

export type StatusKind =
  | "no-video"
  | "reload"
  | "off"
  | "loading-captions"
  | "no-captions"
  | "checking-cache"
  | "describing"
  | "cached"
  | "budget-exhausted"
  | "quota-exceeded"
  | "rate-limited"
  | "error";

export type StatusTone = "neutral" | "busy" | "good" | "warn" | "error";

export interface PanelStatus {
  kind: StatusKind;
  label: string;
  detail: string;
  tone: StatusTone;
}

export interface StatusInput {
  onVideoPage: boolean;
  /** false: no content script in the tab. */
  tabReady?: boolean | null;
  enabled: boolean;
  caption: CaptionState | null;
  description: DescriptionState | null;
  /** The background's API backoff, if any. */
  apiStatus?: ApiError | null;
  now?: number;
}

const LOADING_CAPTIONS = new Set(["waiting", "enabling-captions", "reading-transcript"]);

function retryText(error: ApiError | undefined | null, now: number): string {
  if (!error?.retryAt) return "";
  const minutes = Math.max(1, Math.ceil((error.retryAt - now) / 60_000));
  return ` Trying again in about ${minutes} minute${minutes === 1 ? "" : "s"}.`;
}

/** The header badge: one short label, a sentence of detail and a tone for its colour. */
export function panelStatus(input: StatusInput): PanelStatus {
  const { caption, description, now = Date.now() } = input;
  if (!input.onVideoPage) {
    return {
      kind: "no-video",
      label: "No video",
      detail: "Open a YouTube video in this tab to start describing.",
      tone: "neutral",
    };
  }
  if (input.tabReady === false) {
    return {
      kind: "reload",
      label: "Reload the page",
      detail: "Reload this YouTube tab so Between the Lines can read its captions.",
      tone: "warn",
    };
  }
  if (!input.enabled) {
    return {
      kind: "off",
      label: "Off",
      detail: "Audio descriptions are off: nothing is spoken and no new descriptions are written.",
      tone: "neutral",
    };
  }
  const blocked =
    description?.status === "budget-exhausted" ||
    description?.status === "rate-limited" ||
    description?.status === "quota-exceeded"
      ? description.status
      : input.apiStatus?.code === "budget_exhausted"
        ? "budget-exhausted"
        : null;
  const error = description?.lastError ?? input.apiStatus;
  if (blocked === "budget-exhausted") {
    return {
      kind: "budget-exhausted",
      label: "Budget exhausted",
      detail:
        "The project's shared budget is spent, so no new descriptions can be written. Cached tracks still play for free.",
      tone: "error",
    };
  }
  if (blocked === "quota-exceeded") {
    return {
      kind: "quota-exceeded",
      label: "Daily limit reached",
      detail: `This browser has used today's allowance of live descriptions. Cached tracks still play.${retryText(error, now)}`,
      tone: "warn",
    };
  }
  if (blocked === "rate-limited") {
    return {
      kind: "rate-limited",
      label: "Rate limited",
      detail: `Too many requests in the last minute.${retryText(error, now)}`,
      tone: "warn",
    };
  }
  if (caption?.status === "unavailable" || description?.status === "no-captions") {
    return {
      kind: "no-captions",
      label: "No captions found",
      detail:
        "Descriptions are fitted between lines of dialogue, so this video needs captions (manual or automatic).",
      tone: "warn",
    };
  }
  if (!caption || LOADING_CAPTIONS.has(caption.status)) {
    return {
      kind: "loading-captions",
      label: "Loading captions",
      detail: "Reading the video's captions to find the pauses in dialogue.",
      tone: "busy",
    };
  }
  if (!description || description.status === "idle" || description.status === "checking-cache") {
    return {
      kind: "checking-cache",
      label: "Checking shared track",
      detail: "Looking for descriptions another viewer already paid for.",
      tone: "busy",
    };
  }
  if (description.status === "complete") {
    return {
      kind: "cached",
      label: "Cached track",
      detail: "Loaded from the shared track cache: this video costs $0 to describe.",
      tone: "good",
    };
  }
  if (description.status === "error") {
    return {
      kind: "error",
      label: "Error",
      detail: `The last description request failed${error ? `: ${error.message}` : ""}. Later gaps are still tried.`,
      tone: "error",
    };
  }
  if (description.status === "waiting-captions") {
    return {
      kind: "loading-captions",
      label: "Loading captions",
      detail: "Waiting for caption timing before describing.",
      tone: "busy",
    };
  }
  return {
    kind: "describing",
    label: "Describing",
    detail:
      description.pending.length > 0
        ? "Writing descriptions for the next pauses in dialogue."
        : description.cache === "partial"
          ? "Using the shared track and describing the gaps it is missing just ahead of time."
          : "Describing each pause in dialogue just before it arrives.",
    tone: "busy",
  };
}

/** What happened to a description cue, from the narration log. */
export type CueState = "speaking" | NarrationOutcome | "upcoming";

export type CueItem =
  | { kind: "dialogue"; key: string; start: number; end: number; text: string }
  | {
      kind: "description";
      key: string;
      gapId: string;
      start: number;
      end: number;
      text: string;
      source: DescriptionCue["source"];
      priority: DescriptionCue["priority"];
      state: CueState;
      /** A smart pause: how long the video was held, and whether the viewer cut it short. */
      pause?: { seconds?: number; cancelled: boolean };
    }
  /** A gap with a describe request in flight and no cue yet. */
  | { kind: "pending"; key: string; gapId: string; start: number; end: number };

/** Latest in-gap outcome per gap id (repeats are ignored; a seek back can speak a cue again). */
export function outcomesByGap(narration: NarrationState | null): Map<string, NarrationOutcome> {
  const map = new Map<string, NarrationOutcome>();
  if (!narration) return map;
  for (const entry of narration.log) {
    if (!entry.repeat) map.set(entry.gapId, entry.outcome);
  }
  return map;
}

const gapStartFromId = (gapId: string): number | null => {
  const match = /^g(\d+)$/.exec(gapId);
  return match ? Number(match[1]) / 1000 : null;
};

const ORDER: Record<CueItem["kind"], number> = { description: 0, pending: 1, dialogue: 2 };

/** Smart pauses from the narration log, plus the one being said now. */
function pauseItems(narration: NarrationState): CueItem[] {
  const items: CueItem[] = narration.log
    .filter((e) => e.outcome === "paused-description" && !e.repeat)
    .map((e) => ({
      kind: "description",
      key: `x:${e.gapId}:${e.at}`,
      gapId: e.gapId,
      start: e.mediaTime,
      end: e.mediaTime,
      text: e.text,
      source: "live",
      priority: e.priority,
      state: "paused-description",
      pause: {
        ...(e.pauseSeconds !== undefined ? { seconds: e.pauseSeconds } : {}),
        cancelled: e.reason !== undefined && e.resumed !== true,
      },
    }));
  const now = narration.speaking;
  const start = now?.pause ? /^p(\d+)$/.exec(now.gapId) : null;
  if (now && start) {
    const time = Number(start[1]) / 1000;
    items.push({
      kind: "description",
      key: `x:${now.gapId}:now`,
      gapId: now.gapId,
      start: time,
      end: time,
      text: now.text,
      source: "live",
      priority: "essential",
      state: "speaking",
      pause: { cancelled: false },
    });
  }
  return items;
}

/** Description cues interleaved with dialogue (optional), in time order. */
export function buildCueList(
  caption: CaptionState | null,
  description: DescriptionState | null,
  narration: NarrationState | null,
  options: { dialogue?: boolean } = {},
): CueItem[] {
  const items: CueItem[] = [];
  const videoId = description?.videoId ?? caption?.videoId;
  if (description) {
    const outcomes = outcomesByGap(narration?.videoId === description.videoId ? narration : null);
    const speaking =
      narration?.videoId === description.videoId && narration.speaking && !narration.speaking.repeat
        ? narration.speaking.gapId
        : null;
    const described = new Set<string>();
    for (const cue of description.cues) {
      described.add(cue.gapId);
      items.push({
        kind: "description",
        key: `d:${cue.gapId}`,
        gapId: cue.gapId,
        start: cue.start,
        end: cue.end,
        text: cue.text,
        source: cue.source,
        priority: cue.priority,
        state: cue.gapId === speaking ? "speaking" : (outcomes.get(cue.gapId) ?? "upcoming"),
      });
    }
    for (const gapId of description.pending) {
      if (described.has(gapId)) continue;
      const gap = caption?.gaps.find((g) => g.id === gapId);
      const start = gapStartFromId(gapId) ?? gap?.start;
      if (start === undefined) continue;
      items.push({ kind: "pending", key: `p:${gapId}`, gapId, start, end: gap?.end ?? start });
    }
    if (narration?.videoId === description.videoId) items.push(...pauseItems(narration));
  }
  if (options.dialogue !== false && caption && caption.videoId === videoId) {
    caption.cues.forEach((cue, i) => {
      items.push({
        kind: "dialogue",
        key: `c:${i}:${cue.start}`,
        start: cue.start,
        end: cue.end,
        text: cue.text,
      });
    });
  }
  return items.sort((a, b) => a.start - b.start || ORDER[a.kind] - ORDER[b.kind]);
}

/**
 * The item to highlight at `time`: a description playing now, else dialogue playing now, else the
 * last item that has started. -1 before the first item.
 */
export function currentCueIndex(items: readonly CueItem[], time: number | null): number {
  if (time === null || items.length === 0) return -1;
  let lastStarted = -1;
  let dialogue = -1;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (!item || item.start > time) break;
    lastStarted = i;
    if (time < item.end) {
      if (item.kind !== "dialogue") return i;
      if (dialogue === -1) dialogue = i;
    }
  }
  return dialogue !== -1 ? dialogue : lastStarted;
}

export interface VideoCost {
  /** This video's live spend, USD. */
  spentUsd: number;
  /** Ember calls for this video. */
  calls: number;
  cachedCues: number;
  liveCues: number;
  /** The whole track came from the cache and nothing was described live: $0. */
  fromCache: boolean;
  lastCallUsd: number | null;
  /** Median seconds between cues being ready and their gap starting (negative = late). */
  medianLeadSeconds: number | null;
}

/** This video's cost: the session's own sum, or the `describeResult` events seen, if larger. */
export function videoCost(
  description: DescriptionState | null,
  results: readonly DescribeResultEvent[],
): VideoCost {
  const mine = description ? results.filter((r) => r.videoId === description.videoId) : [];
  const summed = mine.reduce((sum, r) => sum + r.costUsd, 0);
  const cues = description?.cues ?? [];
  const leads = mine
    .filter((r) => !r.pauseCheck)
    .map((r) => r.leadSeconds)
    .sort((a, b) => a - b);
  const calls = description?.calls ?? 0;
  return {
    spentUsd: Math.max(description?.videoSpentUsd ?? 0, summed),
    calls,
    cachedCues: cues.filter((c) => c.source === "cache").length,
    liveCues: cues.filter((c) => c.source === "live").length,
    fromCache: description?.cache === "complete" && calls === 0,
    lastCallUsd: mine.at(-1)?.costUsd ?? null,
    medianLeadSeconds: leads.length ? (leads[Math.floor((leads.length - 1) / 2)] ?? null) : null,
  };
}

/** Talk-over: in-gap TTS that ran into the next line of dialogue, out of those measured. */
export function talkOverStat(counts: NarrationCounts | null | undefined): {
  talkOver: number;
  measured: number;
  rate: number | null;
} {
  const talkOver = counts?.talkOver ?? 0;
  const measured = counts?.measured ?? 0;
  return { talkOver, measured, rate: measured > 0 ? talkOver / measured : null };
}

/** The current description track as WebVTT, or null when there are no cues. */
export function descriptionVtt(description: DescriptionState | null): string | null {
  const cues = (description?.cues ?? []).filter((c) => c.text.trim() && c.end > c.start);
  if (cues.length === 0) return null;
  return toWebVtt(cues.map((c) => ({ id: c.gapId, start: c.start, end: c.end, text: c.text })));
}

export function vttFilename(description: DescriptionState): string {
  return `${description.videoId}.${description.mode}.descriptions.vtt`;
}

/** `m:ss`, or `h:mm:ss` from an hour. */
export function formatTime(seconds: number): string {
  const total = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const s = total % 60;
  const m = Math.floor(total / 60) % 60;
  const h = Math.floor(total / 3600);
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** Spoken form of `formatTime`, e.g. "1 minute 5 seconds". */
export function spokenTime(seconds: number): string {
  const total = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const parts: string[] = [];
  const h = Math.floor(total / 3600);
  const m = Math.floor(total / 60) % 60;
  const s = total % 60;
  const unit = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  if (h) parts.push(unit(h, "hour"));
  if (m) parts.push(unit(m, "minute"));
  if (s || parts.length === 0) parts.push(unit(s, "second"));
  return parts.join(" ");
}

/** Same format as the web demo: fractions of a cent stay visible. */
export function formatUsd(value: number): string {
  if (value === 0) return "$0";
  if (value >= 1) return `$${value.toFixed(2)}`;
  if (value >= 0.01) return `$${value.toFixed(3)}`;
  return `$${value.toPrecision(2)}`;
}

/** `chrome.commands` shortcut → key names; empty when the user (or Chrome) left it unbound. */
export function shortcutKeys(shortcut: string | undefined): string[] {
  return shortcut ? shortcut.split("+").filter(Boolean) : [];
}

export const CUE_STATE_LABEL: Record<CueState, string> = {
  speaking: "Speaking now",
  spoken: "Spoken",
  "skipped-late": "Skipped: arrived late",
  "skipped-overlap": "Skipped: overlapped",
  "skipped-rate": "Skipped: playback too fast",
  interrupted: "Interrupted",
  "paused-description": "Paused for description",
  upcoming: "Upcoming",
};

/** The hackathon's total Ember budget; the API's hard cap (`capUsd`) sits below it. */
export const PROJECT_BUDGET_USD = 10;
