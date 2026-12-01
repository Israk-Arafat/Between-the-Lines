import { createApiClient } from "@/lib/describe/api";
import { encodeKeyframe } from "@/lib/describe/frames";
import { type CaptureOutcome, onMessage } from "@/lib/messaging";
import { apiBaseUrlItem, installIdItem } from "@/lib/settings";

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
