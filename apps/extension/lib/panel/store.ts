import type { BudgetStatus, DescribeMode } from "@btl/core";
import { createStore, type StoreApi } from "zustand/vanilla";
import type { CaptionState } from "../captions/store.ts";
import type { ApiError } from "../describe/api.ts";
import type { DescriptionState } from "../describe/session.ts";
import type {
  DescribeResultEvent,
  FrameStatus,
  PlaybackState,
  TtsVoiceInfo,
} from "../messaging.ts";
import type { NarrationState } from "../narrate/narrator.ts";
import {
  DEFAULT_NARRATION_SETTINGS,
  type NarrationSettings,
  normalizeNarrationSettings,
} from "../narrate/settings.ts";

export interface Shortcut {
  name: string;
  description: string;
  /** Empty when unbound. */
  shortcut: string;
}

/** Side effects the panel asks for; `connect.ts` implements them with the extension APIs. */
export interface PanelApi {
  saveSettings(patch: Partial<NarrationSettings>): Promise<unknown>;
  saveMode(mode: DescribeMode): Promise<unknown>;
  seek(time: number): Promise<boolean>;
  /** Asks for the optional `<all_urls>` permission; true when granted. */
  requestCapturePermission(): Promise<boolean>;
  openShortcutSettings(): void;
  refreshBudget(): Promise<unknown>;
  download(filename: string, text: string, type: string): void;
}

export interface PanelData {
  tabId: number | null;
  /** The active tab is a YouTube video page. */
  onVideoPage: boolean;
  /** The tab's content script answered (false: the tab was open before install; reload it). */
  tabReady: boolean | null;
  caption: CaptionState | null;
  description: DescriptionState | null;
  narration: NarrationState | null;
  playback: PlaybackState | null;
  /** `describeResult` events for the current video, oldest first. */
  results: DescribeResultEvent[];
  budget: BudgetStatus | null;
  budgetError: string | null;
  budgetUpdatedAt: number | null;
  apiStatus: ApiError | null;
  settings: NarrationSettings;
  mode: DescribeMode;
  voices: TtsVoiceInfo[];
  shortcuts: Shortcut[];
  frame: FrameStatus | null;
  /** The optional `<all_urls>` host permission (screenshot frame fallback). */
  allUrls: boolean;
  showDialogue: boolean;
  /** Polite announcement for the panel's live region (status changes, action results). */
  announcement: string;
}

export interface PanelActions {
  setTab(tabId: number | null, onVideoPage: boolean): void;
  setTabReady(ready: boolean): void;
  setCaption(state: CaptionState | null): void;
  setDescription(state: DescriptionState | null): void;
  setNarration(state: NarrationState | null): void;
  setPlayback(state: PlaybackState | null): void;
  addResult(result: DescribeResultEvent): void;
  setBudget(budget: BudgetStatus | null, error?: string | null): void;
  setApiStatus(status: ApiError | null): void;
  setSettings(settings: Partial<NarrationSettings> | null | undefined): void;
  setMode(mode: DescribeMode): void;
  setVoices(voices: TtsVoiceInfo[]): void;
  setShortcuts(shortcuts: Shortcut[]): void;
  setFrame(frame: FrameStatus | null): void;
  setAllUrls(granted: boolean): void;
  setShowDialogue(show: boolean): void;
  announce(text: string): void;

  /** Optimistic: the panel updates at once, storage follows and the tab reacts via `watch`. */
  updateSettings(patch: Partial<NarrationSettings>): Promise<void>;
  changeMode(mode: DescribeMode): Promise<void>;
  seek(time: number): Promise<void>;
  requestCapturePermission(): Promise<void>;
  openShortcutSettings(): void;
  exportTrack(filename: string, vtt: string): void;
}

export type PanelState = PanelData & PanelActions;
export type PanelStore = StoreApi<PanelState>;

const RESULTS_LIMIT = 500;

export const initialPanelData = (): PanelData => ({
  tabId: null,
  onVideoPage: false,
  tabReady: null,
  caption: null,
  description: null,
  narration: null,
  playback: null,
  results: [],
  budget: null,
  budgetError: null,
  budgetUpdatedAt: null,
  apiStatus: null,
  settings: DEFAULT_NARRATION_SETTINGS,
  mode: "essential",
  voices: [],
  shortcuts: [],
  frame: null,
  allUrls: false,
  showDialogue: true,
  announcement: "",
});

/** Per-tab data, cleared whenever the panel follows another tab. */
const TAB_DATA = {
  tabReady: null,
  caption: null,
  description: null,
  narration: null,
  playback: null,
  results: [],
  frame: null,
} satisfies Partial<PanelData>;

export function createPanelStore(api: PanelApi, initial: Partial<PanelData> = {}): PanelStore {
  return createStore<PanelState>()((set, get) => ({
    ...initialPanelData(),
    ...initial,

    setTab(tabId, onVideoPage) {
      if (tabId === get().tabId) {
        if (onVideoPage !== get().onVideoPage)
          set({ onVideoPage, ...(onVideoPage ? {} : TAB_DATA) });
        return;
      }
      set({ tabId, onVideoPage, ...TAB_DATA });
    },
    setTabReady(tabReady) {
      set({ tabReady });
    },
    setCaption(caption) {
      set({ caption });
    },
    setDescription(description) {
      const { results } = get();
      const videoId = description?.videoId;
      set({
        description,
        results: videoId ? results.filter((r) => r.videoId === videoId) : [],
      });
    },
    setNarration(narration) {
      set({ narration });
    },
    setPlayback(playback) {
      set({ playback });
    },
    addResult(result) {
      const { description, results } = get();
      if (description && description.videoId !== result.videoId) return;
      set({ results: [...results, result].slice(-RESULTS_LIMIT) });
    },
    setBudget(budget, error = null) {
      if (budget) set({ budget, budgetError: null, budgetUpdatedAt: Date.now() });
      else set({ budgetError: error });
    },
    setApiStatus(apiStatus) {
      set({ apiStatus });
    },
    setSettings(settings) {
      set({ settings: normalizeNarrationSettings(settings) });
    },
    setMode(mode) {
      set({ mode });
    },
    setVoices(voices) {
      set({ voices: [...voices].sort((a, b) => a.voiceName.localeCompare(b.voiceName)) });
    },
    setShortcuts(shortcuts) {
      set({ shortcuts });
    },
    setFrame(frame) {
      set({ frame });
    },
    setAllUrls(allUrls) {
      set({ allUrls });
    },
    setShowDialogue(showDialogue) {
      set({ showDialogue });
    },
    announce(text) {
      // A trailing zero-width space makes a repeated message a change the screen reader announces.
      set({ announcement: get().announcement === text ? `${text}\u200b` : text });
    },

    async updateSettings(patch) {
      set({ settings: normalizeNarrationSettings({ ...get().settings, ...patch }) });
      await api.saveSettings(patch);
    },
    async changeMode(mode) {
      if (mode === get().mode) return;
      set({ mode });
      await api.saveMode(mode);
    },
    async seek(time) {
      const ok = await api.seek(time).catch(() => false);
      if (!ok) get().announce("Could not seek: the video isn't ready.");
    },
    async requestCapturePermission() {
      const granted = await api.requestCapturePermission().catch(() => false);
      set({ allUrls: granted || get().allUrls });
      get().announce(
        granted
          ? "Screenshot access granted. Frames will be captured from the next sample."
          : "Screenshot access was not granted.",
      );
    },
    openShortcutSettings() {
      api.openShortcutSettings();
    },
    exportTrack(filename, vtt) {
      api.download(filename, vtt, "text/vtt");
      get().announce(`Downloaded ${filename}.`);
    },
  }));
}

/** The panel should offer `<all_urls>` only when canvas capture failed and screenshots fail too. */
export function needsCapturePermission(state: Pick<PanelData, "frame" | "allUrls">): boolean {
  return !state.allUrls && state.frame?.source === "capture" && !!state.frame.captureError;
}
