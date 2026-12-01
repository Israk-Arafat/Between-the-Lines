import { createApiClient } from "@/lib/describe/api";
import { encodeKeyframe } from "@/lib/describe/frames";
import { type CaptureOutcome, onMessage, sendMessage } from "@/lib/messaging";
import type { SpeechEvent } from "@/lib/narrate/narrator";
import { apiBaseUrlItem, installIdItem, updateNarrationSettings } from "@/lib/settings";

/** Chrome allows about 2 `captureVisibleTab` calls a second. */
const CAPTURE_INTERVAL_MS = 500;

export default defineBackground(() => {
  browser.sidePanel?.setPanelBehavior({ openPanelOnActionClick: true }).catch(console.error);

  const api = createApiClient({
    baseUrl: () => apiBaseUrlItem.getValue(),
    installId: () => installIdItem.getValue(),
  });

  onMessage("describe", ({ data }) => api.describe(data));
  onMessage("fetchTrack", ({ data }) => api.track(data.videoId, data.mode));
  onMessage("getApiStatus", () => api.blocked);
  onMessage("getBudget", () => api.budget());

  // Narration speech: one utterance at a time for the whole browser; events go back to the tab.
  let currentUtterance: string | null = null;
  const voiceNames = async () => new Set((await browser.tts.getVoices()).map((v) => v.voiceName));
  onMessage("getVoices", async () =>
    (await browser.tts.getVoices())
      .filter((v) => v.voiceName)
      .map((v) => ({ voiceName: v.voiceName ?? "", lang: v.lang, remote: v.remote })),
  );
  onMessage("speak", async ({ data, sender }) => {
    const tabId = sender.tab?.id;
    if (tabId === undefined || !browser.tts) return false;
    const { id, text, rate } = data;
    const voiceName =
      data.voiceName && (await voiceNames()).has(data.voiceName) ? data.voiceName : undefined;
    currentUtterance = id;
    let startedAt: number | null = null;
    const forward = (event: SpeechEvent & { id: string }) =>
      sendMessage("speechEvent", event, tabId).catch(() => {});
    browser.tts.speak(text, {
      rate,
      voiceName,
      lang: voiceName ? undefined : "en-US",
      enqueue: false,
      onEvent: (event) => {
        switch (event.type) {
          case "start":
            startedAt = Date.now();
            forward({ id, type: "start" });
            break;
          case "end":
            forward({
              id,
              type: "end",
              durationMs: startedAt === null ? undefined : Date.now() - startedAt,
            });
            break;
          case "interrupted":
          case "cancelled":
            forward({ id, type: "interrupted" });
            break;
          case "error":
            forward({ id, type: "error", error: event.errorMessage ?? "speech error" });
            break;
        }
        if (["end", "interrupted", "cancelled", "error"].includes(event.type)) {
          if (currentUtterance === id) currentUtterance = null;
        }
      },
    });
    return true;
  });
  onMessage("stopSpeaking", ({ data }) => {
    if (currentUtterance !== data.id) return;
    currentUtterance = null;
    browser.tts.stop();
  });

  // Alt+Shift+D / Alt+Shift+L. The tab's narrator announces the change; elsewhere we do.
  const onCommand = async (command: string, tab?: Browser.tabs.Tab) => {
    const tabId =
      tab?.id ?? (await browser.tabs.query({ active: true, currentWindow: true }))[0]?.id;
    if (command === "toggle-descriptions") {
      const { enabled } = await updateNarrationSettings((s) => ({ enabled: !s.enabled }));
      const told =
        tabId !== undefined &&
        (await sendMessage("narrationCommand", { command: "toggle", enabled }, tabId).then(
          () => true,
          () => false,
        ));
      if (!told)
        browser.tts.speak(`Audio descriptions ${enabled ? "on" : "off"}`, { enqueue: false });
    } else if (command === "repeat-description" && tabId !== undefined) {
      await sendMessage("narrationCommand", { command: "repeat" }, tabId).catch(() => {});
    }
  };
  browser.commands.onCommand.addListener(onCommand);
  // Debug builds: run a shortcut from the service worker console, e.g. btlCommand("repeat-description").
  if (import.meta.env.DEV || import.meta.env.WXT_BTL_DEBUG === "true") {
    Object.assign(globalThis, { btlCommand: onCommand });
  }

  let lastCapture = 0;
  let captureQueue: Promise<unknown> = Promise.resolve();
  onMessage("captureFrame", ({ data, sender }) => {
    const run = async (): Promise<CaptureOutcome> => {
      const windowId = sender.tab?.windowId;
      if (windowId === undefined || !sender.tab?.active) {
        return { ok: false, error: "tab is not visible" };
      }
      const wait = lastCapture + CAPTURE_INTERVAL_MS - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      lastCapture = Date.now();
      try {
        const shot = await browser.tabs.captureVisibleTab(windowId, {
          format: "jpeg",
          quality: 90,
        });
        const bitmap = await createImageBitmap(await (await fetch(shot)).blob());
        const { rect, dpr } = data;
        const x = Math.max(0, Math.round(rect.x * dpr));
        const y = Math.max(0, Math.round(rect.y * dpr));
        const width = Math.min(bitmap.width - x, Math.round(rect.width * dpr));
        const height = Math.min(bitmap.height - y, Math.round(rect.height * dpr));
        if (width < 16 || height < 16) {
          bitmap.close();
          return { ok: false, error: "player not visible" };
        }
        const image = await encodeKeyframe(bitmap, { x, y, width, height });
        bitmap.close();
        return { ok: true, image };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    };
    // One capture at a time, spaced CAPTURE_INTERVAL_MS apart.
    const result = captureQueue.then(run, run);
    captureQueue = result;
    return result;
  });
});
