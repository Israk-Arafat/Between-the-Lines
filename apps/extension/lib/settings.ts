import { DescribeMode } from "@btl/core";
import { storage } from "wxt/utils/storage";
import { DEPLOYED_API } from "./describe/api.ts";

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

export function randomInstallId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}
