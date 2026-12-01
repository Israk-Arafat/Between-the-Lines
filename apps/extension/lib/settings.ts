import { DescribeMode } from "@btl/core";
import { storage } from "wxt/utils/storage";
import { DEPLOYED_API } from "./describe/api.ts";
import {
  DEFAULT_NARRATION_SETTINGS,
  type NarrationSettings,
  normalizeNarrationSettings,
} from "./narrate/settings.ts";

/** Random, persistent, anonymous id the API uses for per-install quotas and rate limits. */
export const installIdItem = storage.defineItem<string>("local:installId", {
  init: () => randomInstallId(),
});

/**
 * API base URL. Defaults to the deployed worker, or `WXT_BTL_API_URL` at build time; override at
 * runtime from the service worker console with
 * `chrome.storage.local.set({ apiBaseUrl: "http://localhost:8787" })`.
 */
export const apiBaseUrlItem = storage.defineItem<string>("local:apiBaseUrl", {
  fallback: import.meta.env.WXT_BTL_API_URL || DEPLOYED_API,
});

/** Describe mode for new videos (T10 exposes it in the side panel). */
export const describeModeItem = storage.defineItem<DescribeMode>("local:describeMode", {
  fallback: "essential",
});

export async function getDescribeMode(): Promise<DescribeMode> {
  const parsed = DescribeMode.safeParse(await describeModeItem.getValue());
  return parsed.success ? parsed.data : "essential";
}

/**
 * Narration settings (T10 edits them in the side panel). Stored as one object; missing or
 * out-of-range fields fall back to `DEFAULT_NARRATION_SETTINGS`. Write with
 * `updateNarrationSettings`, read with `getNarrationSettings`, react with `narrationItem.watch`.
 */
export const narrationItem = storage.defineItem<Partial<NarrationSettings>>("local:narration", {
  fallback: DEFAULT_NARRATION_SETTINGS,
});

export async function getNarrationSettings(): Promise<NarrationSettings> {
  return normalizeNarrationSettings(await narrationItem.getValue());
}

export async function updateNarrationSettings(
  change: Partial<NarrationSettings> | ((current: NarrationSettings) => Partial<NarrationSettings>),
): Promise<NarrationSettings> {
  const current = await getNarrationSettings();
  const next = normalizeNarrationSettings({
    ...current,
    ...(typeof change === "function" ? change(current) : change),
  });
  await narrationItem.setValue(next);
  return next;
}

export function randomInstallId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}
