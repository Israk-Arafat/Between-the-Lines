import { defineExtensionMessaging } from "@webext-core/messaging";
import type { CaptionState } from "./captions/store.ts";

/**
 * Typed extension messaging. The YouTube content script answers `getCaptionState` and broadcasts
 * `captionStateChanged` whenever cues, gaps or status change for the tab's current video.
 *
 * From the side panel or background: `sendMessage("getCaptionState", undefined, tabId)`.
 */
export interface ProtocolMap {
  getCaptionState(): CaptionState | null;
  /** `null` when the tab leaves a video page. */
  captionStateChanged(state: CaptionState | null): void;
}

export const { sendMessage, onMessage } = defineExtensionMessaging<ProtocolMap>();
