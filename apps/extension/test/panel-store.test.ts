import { describe, expect, it, vi } from "vitest";
import { createPanelStore, needsCapturePermission, type PanelApi } from "../lib/panel/store.ts";
import { caption, description, narration, result } from "./panel-fixtures.ts";

function setup(overrides: Partial<PanelApi> = {}) {
  const api: PanelApi = {
    saveSettings: vi.fn(async () => {}),
    saveMode: vi.fn(async () => {}),
    seek: vi.fn(async () => true),
    requestCapturePermission: vi.fn(async () => true),
    openShortcutSettings: vi.fn(),
    refreshBudget: vi.fn(async () => {}),
    download: vi.fn(),
    ...overrides,
  };
  return { api, store: createPanelStore(api) };
}

describe("panel store", () => {
  it("clears per-tab state when following another tab or leaving the video page", () => {
    const { store } = setup();
    const s = store.getState();
    s.setTab(1, true);
    s.setCaption(caption());
    s.setDescription(description());
    s.setNarration(narration());
    s.addResult(result());
    s.setTab(1, true);
    expect(store.getState().results).toHaveLength(1);
    s.setTab(2, true);
    expect(store.getState()).toMatchObject({
      tabId: 2,
      caption: null,
      description: null,
      narration: null,
      results: [],
    });
    s.setCaption(caption());
    s.setTab(2, false);
    expect(store.getState().caption).toBeNull();
  });

  it("keeps describe results for the current video only", () => {
    const { store } = setup();
    const s = store.getState();
    s.setDescription(description());
    s.addResult(result());
    s.addResult(result({ videoId: "other" }));
    expect(store.getState().results).toHaveLength(1);
    s.setDescription(description({ videoId: "other" }));
    expect(store.getState().results).toEqual([]);
  });

  it("updates settings optimistically, normalized, and saves the patch", async () => {
    const { store, api } = setup();
    await store.getState().updateSettings({ rate: 3, output: "screen-reader" });
    expect(store.getState().settings).toMatchObject({ rate: 1.4, output: "screen-reader" });
    expect(api.saveSettings).toHaveBeenCalledWith({ rate: 3, output: "screen-reader" });
    store.getState().setSettings({ enabled: false });
    expect(store.getState().settings).toMatchObject({ enabled: false, rate: 1 });
  });

  it("saves a mode change once", async () => {
    const { store, api } = setup();
    await store.getState().changeMode("essential");
    await store.getState().changeMode("cinematic");
    expect(api.saveMode).toHaveBeenCalledTimes(1);
    expect(store.getState().mode).toBe("cinematic");
  });

  it("announces failed seeks, permission results and downloads, re-announcing repeats", async () => {
    const { store, api } = setup({
      seek: vi.fn(async () => false),
      requestCapturePermission: vi.fn(async () => false),
    });
    await store.getState().seek(12);
    expect(api.seek).toHaveBeenCalledWith(12);
    expect(store.getState().announcement).toMatch(/Could not seek/);
    await store.getState().requestCapturePermission();
    expect(store.getState()).toMatchObject({
      allUrls: false,
      announcement: "Screenshot access was not granted.",
    });
    store.getState().exportTrack("a.vtt", "WEBVTT\n");
    expect(api.download).toHaveBeenCalledWith("a.vtt", "WEBVTT\n", "text/vtt");
    const first = store.getState().announcement;
    store.getState().exportTrack("a.vtt", "WEBVTT\n");
    expect(store.getState().announcement).not.toBe(first);
    expect(store.getState().announcement.startsWith(first)).toBe(true);
  });

  it("asks for <all_urls> only when canvas and screenshot capture both failed", () => {
    expect(needsCapturePermission({ allUrls: false, frame: null })).toBe(false);
    expect(
      needsCapturePermission({ allUrls: false, frame: { source: "canvas", captureError: null } }),
    ).toBe(false);
    expect(
      needsCapturePermission({ allUrls: false, frame: { source: "capture", captureError: null } }),
    ).toBe(false);
    expect(
      needsCapturePermission({
        allUrls: false,
        frame: { source: "capture", captureError: "Missing activeTab" },
      }),
    ).toBe(true);
    expect(
      needsCapturePermission({
        allUrls: true,
        frame: { source: "capture", captureError: "Missing activeTab" },
      }),
    ).toBe(false);
  });
});
