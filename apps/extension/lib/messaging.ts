import type { DescribeMode, Usage } from "@btl/core";
import { defineExtensionMessaging } from "@webext-core/messaging";
import type { CaptionState } from "./captions/store.ts";
import type {
  ApiError,
  DescribeOutcome,
  LiveDescribeRequest,
  TrackOutcome,
} from "./describe/api.ts";
import type { SourceRect } from "./describe/frames.ts";
import type { DescriptionState } from "./describe/session.ts";
import type { NarrationState, SpeechEvent } from "./narrate/narrator.ts";

/** Content script → background: speak with `chrome.tts`, replacing anything being spoken. */
export interface SpeakRequest {
  /** Echoed in `speechEvent` so stale events can be ignored. */
  id: string;
  text: string;
  rate: number;
  /** Empty or unknown: the default voice. */
  voiceName?: string;
}

export interface TtsVoiceInfo {
  voiceName: string;
  lang?: string;
  remote?: boolean;
}

/** Background → the YouTube tab: a keyboard shortcut (`commands` API). */
export type NarrationCommand = { command: "toggle"; enabled: boolean } | { command: "repeat" };

/** Broadcast once per successful describe call, so the cost meter can sum `costUsd`. */
export interface DescribeResultEvent {
  videoId: string;
  gapIds: string[];
  cueCount: number;
  costUsd: number;
  usage: Usage;
  /** Request → cues ready, ms. */
  latencyMs: number;
  /** Media seconds between the cues being ready and the first gap's start (negative = late). */
  leadSeconds: number;
}

export type CaptureOutcome = { ok: true; image: string } | { ok: false; error: string };

/**
 * Typed extension messaging.
 *
 * The YouTube content script answers `getCaptionState` / `getDescriptionState` /
 * `getNarrationState` and broadcasts `captionStateChanged`, `descriptionStateChanged`,
 * `describeResult` and `narrationStateChanged`. From the side panel or background:
 * `sendMessage("getDescriptionState", undefined, tabId)`.
 *
 * The background answers `describe`, `fetchTrack`, `captureFrame`, `getApiStatus`, `speak`,
 * `stopSpeaking` and `getVoices`, and sends `speechEvent` / `narrationCommand` to the tab.
 */
export interface ProtocolMap {
  getCaptionState(): CaptionState | null;
  /** `null` when the tab leaves a video page. */
  captionStateChanged(state: CaptionState | null): void;

  getDescriptionState(): DescriptionState | null;
  /** `null` when the tab leaves a video page. */
  descriptionStateChanged(state: DescriptionState | null): void;
  describeResult(result: DescribeResultEvent): void;

  /** `POST /v1/describe` with this install's id; never throws. */
  describe(request: LiveDescribeRequest): DescribeOutcome;
  /** `GET /v1/tracks/:videoId?mode=`; never throws. */
  fetchTrack(data: { videoId: string; mode: DescribeMode }): TrackOutcome;
  /** Fallback frame grab: the sender tab's screenshot cropped to `rect` (CSS px), 512 px JPEG. */
  captureFrame(data: { rect: SourceRect; dpr: number }): CaptureOutcome;
  /** The API backoff in effect, if any. */
  getApiStatus(): ApiError | null;

  getNarrationState(): NarrationState | null;
  /** On every narration change (speech start/end, skips, settings); `null` off video pages. */
  narrationStateChanged(state: NarrationState | null): void;
  /** Returns false if `chrome.tts` is unavailable. */
  speak(request: SpeakRequest): boolean;
  /** Stops speech if `id` is still the current utterance. */
  stopSpeaking(data: { id: string }): void;
  speechEvent(event: SpeechEvent & { id: string }): void;
  getVoices(): TtsVoiceInfo[];
  narrationCommand(command: NarrationCommand): void;
}

export const { sendMessage, onMessage } = defineExtensionMessaging<ProtocolMap>();
