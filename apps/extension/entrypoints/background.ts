import { createApiClient } from "@/lib/describe/api";
import { encodeKeyframe } from "@/lib/describe/frames";
import { type CaptureOutcome, onMessage, sendMessage } from "@/lib/messaging";
import type { SpeechEvent } from "@/lib/narrate/narrator";
import { createVoicePreparation } from "@/lib/narrate/voice-preparation";
import { extensionDefaultVoice } from "@/lib/narrate/voices";
import { apiBaseUrlItem, installIdItem, updateNarrationSettings } from "@/lib/settings";

/** Chrome allows about 2 `captureVisibleTab` calls a second. */
const CAPTURE_INTERVAL_MS = 500;
const SPEECH_START_TIMEOUT_MS = 4000;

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
  let currentUtterance: { id: string; tabId: number } | null = null;
  const failedVoices = new Set<string>();
  const voicePreparation = createVoicePreparation(browser.tts, () => currentUtterance !== null);
  browser.tts?.onVoicesChanged?.addListener(() => {
    voicePreparation.invalidateVoices();
    failedVoices.clear();
  });
  onMessage("getVoices", voicePreparation.readVoices);
  onMessage("prepareSpeech", async ({ data, sender }) => {
    if (!browser.tts || !sender.tab?.active) return;
    await voicePreparation.prepare(data.voiceName, failedVoices).catch(() => {});
  });
  onMessage("speak", async ({ data, sender }) => {
    const tabId = sender.tab?.id;
    if (tabId === undefined || !browser.tts) return false;
    const { id, text, rate } = data;
    const previous = currentUtterance;
    const request = { id, tabId };
    currentUtterance = request;
    if (previous) {
      void browser.tts.stop();
      void sendMessage(
        "speechEvent",
        { id: previous.id, type: "interrupted" },
        previous.tabId,
      ).catch(() => {});
    }
    const voices = (await voicePreparation.readVoices().catch(() => [])).filter(
      (voice) => !failedVoices.has(voice.voiceName),
    );
    if (currentUtterance !== request) return true;
    const first =
      voices.find((voice) => voice.voiceName === data.voiceName) ?? extensionDefaultVoice(voices);
    const fallback = extensionDefaultVoice(
      voices.filter((voice) => voice.voiceName !== first?.voiceName),
    );
    const forward = (event: SpeechEvent & { id: string }) =>
      sendMessage("speechEvent", event, tabId).catch(() => {});

    const speak = (voiceName: string | undefined, canRetry: boolean) => {
      let startedAt: number | null = null;
      let ended = false;
      const finish = (event: SpeechEvent) => {
        clearTimeout(startTimer);
        if (ended || currentUtterance !== request) return;
        ended = true;
        if (event.type === "error" && startedAt === null && voiceName) {
          failedVoices.add(voiceName);
          if (canRetry) {
            speak(fallback?.voiceName, false);
            return;
          }
        }
        currentUtterance = null;
        if (event.type === "error" && startedAt === null) void browser.tts.stop();
        forward({ ...event, id });
      };
      const startTimer = setTimeout(
        () => finish({ type: "error", error: "voice did not start" }),
        SPEECH_START_TIMEOUT_MS,
      );
      void browser.tts
        .speak(text, {
          rate,
          voiceName,
          lang: voiceName ? undefined : "en-US",
          enqueue: false,
          onEvent: (event) => {
            if (ended || currentUtterance !== request) return;
            switch (event.type) {
              case "start":
                clearTimeout(startTimer);
                startedAt = Date.now();
                forward({ id, type: "start" });
                break;
              case "end":
                voicePreparation.noteVoiceUsed(voiceName);
                finish({
                  type: "end",
                  durationMs: startedAt === null ? undefined : Date.now() - startedAt,
                });
                break;
              case "interrupted":
              case "cancelled":
                finish({ type: "interrupted" });
                break;
              case "error":
                finish({ type: "error", error: event.errorMessage ?? "speech error" });
                break;
            }
          },
        })
        .catch((error: unknown) =>
          finish({ type: "error", error: error instanceof Error ? error.message : String(error) }),
        );
    };
    speak(first?.voiceName, !!first);
    return true;
  });
  onMessage("stopSpeaking", ({ data }) => {
    if (currentUtterance?.id !== data.id) return;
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
