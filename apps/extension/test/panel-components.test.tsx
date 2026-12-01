// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../entrypoints/sidepanel/App.tsx";
import { PanelProvider } from "../entrypoints/sidepanel/components/context.tsx";
import { createPanelStore, type PanelApi, type PanelData } from "../lib/panel/store.ts";
import { caption, description, logEntry, narration, result } from "./panel-fixtures.ts";

afterEach(cleanup);

function setup(initial: Partial<PanelData> = {}) {
  const api: PanelApi = {
    saveSettings: vi.fn(async () => {}),
    saveMode: vi.fn(async () => {}),
    seek: vi.fn(async () => true),
    requestCapturePermission: vi.fn(async () => true),
    openShortcutSettings: vi.fn(),
    refreshBudget: vi.fn(async () => {}),
    download: vi.fn(),
  };
  const store = createPanelStore(api, {
    tabId: 7,
    onVideoPage: true,
    tabReady: true,
    caption: caption(),
    description: description({ calls: 1, videoSpentUsd: 0.0002 }),
    narration: narration({
      log: [logEntry()],
      counts: { ...narration().counts, spoken: 1, measured: 1 },
    }),
    playback: {
      videoId: "R6MlUcmOul8",
      time: 3,
      duration: 734,
      paused: false,
      playbackRate: 1,
      ad: false,
    },
    results: [result()],
    budget: {
      spentUsd: 0.0325,
      capUsd: 9,
      calls: 140,
      avgCostPerMin: 0.0006,
      minutesDescribed: 55,
    },
    voices: [{ voiceName: "Microsoft David", lang: "en-US" }],
    shortcuts: [
      {
        name: "toggle-descriptions",
        description: "Turn audio descriptions on or off",
        shortcut: "Alt+Shift+D",
      },
      {
        name: "repeat-description",
        description: "Repeat the last audio description",
        shortcut: "",
      },
    ],
    ...initial,
  });
  const view = render(
    <PanelProvider store={store}>
      <App />
    </PanelProvider>,
  );
  return { api, store, ...view };
}

async function axeViolations(container: HTMLElement) {
  const results = await axe.run(container, {
    // happy-dom doesn't lay out or paint; contrast is checked in Chromium instead.
    rules: { "color-contrast": { enabled: false } },
  });
  return results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`);
}

describe("side panel", () => {
  it("has no axe violations during playback, with no video, and when capture is blocked", async () => {
    const playing = setup();
    expect(await axeViolations(playing.container)).toEqual([]);
    cleanup();
    const idle = setup({ onVideoPage: false, caption: null, description: null, narration: null });
    expect(await axeViolations(idle.container)).toEqual([]);
    cleanup();
    const blocked = setup({ frame: { source: "capture", captureError: "no activeTab" } });
    expect(await axeViolations(blocked.container)).toEqual([]);
  });

  it("shows the status, the video, cost and the real shortcuts", () => {
    setup();
    expect(screen.getByTestId("status-badge").textContent).toContain("Describing");
    expect(screen.getByTestId("video-title").textContent).toBe("Tears of Steel");
    expect(screen.getByTestId("video-cost").textContent).toBe("$0.00020");
    expect(screen.getByTestId("video-calls").textContent).toBe("1");
    expect(screen.getByTestId("budget-spent").textContent).toContain("$0.033");
    expect(screen.getByRole("meter", { name: "Project budget spent" })).toBeTruthy();
    const shortcuts = within(screen.getByTestId("shortcuts"));
    expect(shortcuts.getByText("Not set")).toBeTruthy();
    expect(shortcuts.getAllByText("Alt")).toHaveLength(1);
  });

  it("lists cues with their narration state, highlights the current one and seeks on click", () => {
    const { api } = setup();
    const list = screen.getByRole("list", { name: "Description and dialogue cues" });
    const current = within(list)
      .getAllByRole("button")
      .find((b) => b.getAttribute("aria-current") === "true");
    expect(current?.textContent).toContain("A robot arm rises.");
    expect(current?.textContent).toContain("Spoken · cached");
    fireEvent.click(within(list).getByRole("button", { name: /You're not ready/ }));
    expect(api.seek).toHaveBeenCalledWith(8);
    fireEvent.click(screen.getByRole("checkbox", { name: "Show dialogue" }));
    expect(within(list).getAllByRole("button")).toHaveLength(1);
  });

  it("shows smart pauses in the cue list with how long the video was held", () => {
    setup({
      narration: narration({
        log: [
          logEntry({
            gapId: "p9000",
            text: "Slide: Results.",
            outcome: "paused-description",
            mediaTime: 9,
            pauseSeconds: 3.2,
            resumed: true,
          }),
        ],
      }),
    });
    const list = screen.getByRole("list", { name: "Description and dialogue cues" });
    const row = within(list).getByRole("button", { name: /Slide: Results\./ });
    expect(row.textContent).toContain("Paused for description · 3.2 s");
  });

  it("makes the cue list one tab stop on the current cue, with arrow keys inside", () => {
    setup();
    const list = screen.getByRole("list", { name: "Description and dialogue cues" });
    const buttons = within(list).getAllByRole("button");
    const tabbable = buttons.filter((b) => b.tabIndex === 0);
    expect(tabbable).toHaveLength(1);
    expect(tabbable[0]?.getAttribute("aria-current")).toBe("true");
    tabbable[0]?.focus();
    fireEvent.keyDown(tabbable[0] as HTMLElement, { key: "ArrowDown" });
    expect(document.activeElement).toBe(buttons[2]);
    expect(buttons[2]?.tabIndex).toBe(0);
    fireEvent.keyDown(buttons[2] as HTMLElement, { key: "Home" });
    expect(document.activeElement).toBe(buttons[0]);
  });

  it("changes settings through the store", () => {
    const { api, store } = setup();
    fireEvent.click(screen.getByRole("switch", { name: "Audio descriptions" }));
    expect(api.saveSettings).toHaveBeenCalledWith({ enabled: false });
    expect(screen.getByTestId("status-badge").textContent).toContain("Off");

    fireEvent.click(screen.getByRole("radio", { name: "My screen reader" }));
    expect(api.saveSettings).toHaveBeenCalledWith({ output: "screen-reader" });
    expect((screen.getByLabelText("Voice") as HTMLSelectElement).disabled).toBe(true);

    fireEvent.change(screen.getByRole("slider", { name: /Video volume while describing/ }), {
      target: { value: "0.5" },
    });
    expect(store.getState().settings.duckLevel).toBe(0.5);
    fireEvent.change(screen.getByLabelText("Description style"), {
      target: { value: "learning" },
    });
    expect(api.saveMode).toHaveBeenCalledWith("learning");
    fireEvent.change(screen.getByLabelText("Pause the video for important visuals"), {
      target: { value: "off" },
    });
    expect(api.saveSettings).toHaveBeenCalledWith({ smartPause: "off" });
    expect(store.getState().settings.smartPause).toBe("off");
    fireEvent.click(screen.getByRole("button", { name: "Change shortcuts in Chrome" }));
    expect(api.openShortcutSettings).toHaveBeenCalled();
  });

  it("exports the track as WebVTT and announces it", () => {
    const { api } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Download description track (.vtt)" }));
    expect(api.download).toHaveBeenCalledWith(
      "R6MlUcmOul8.essential.descriptions.vtt",
      expect.stringContaining("A robot arm rises."),
      "text/vtt",
    );
    expect(screen.getByTestId("announcer").textContent).toContain("Downloaded");
  });

  it("announces status changes in the live region, not cues", () => {
    const { store } = setup();
    const region = screen.getByTestId("announcer");
    expect(region.textContent).toBe("");
    act(() => {
      store
        .getState()
        .setNarration(
          narration({ speaking: { gapId: "g2700", text: "A robot arm rises.", repeat: false } }),
        );
    });
    expect(region.textContent).toBe("");
    act(() => {
      store.getState().setDescription(description({ status: "budget-exhausted" }));
    });
    expect(region.textContent).toBe("Status: Budget exhausted.");
  });

  it("offers the screenshot permission only when capture failed", () => {
    setup();
    expect(screen.queryByRole("button", { name: "Allow screenshot capture" })).toBeNull();
    cleanup();
    const { api } = setup({ frame: { source: "capture", captureError: "no activeTab" } });
    fireEvent.click(screen.getByRole("button", { name: "Allow screenshot capture" }));
    expect(api.requestCapturePermission).toHaveBeenCalledTimes(1);
  });

  it("shows a cached track as $0", () => {
    setup({
      description: description({ status: "complete", cache: "complete", calls: 0 }),
      results: [],
    });
    expect(screen.getByTestId("status-badge").textContent).toContain("Cached track");
    expect(screen.getByText(/Loaded from the shared cache/)).toBeTruthy();
    expect(screen.getByTestId("video-cost").textContent).toBe("$0");
  });
});
