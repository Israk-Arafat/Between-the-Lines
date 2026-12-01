import { MAX_FRAME_BYTES } from "@btl/core";

/** Keyframes are 512 px wide JPEGs at quality 0.7 (plan 5.2), stepping down to stay ≤ 120 KB. */
export const KEYFRAME_WIDTH = 512;
const JPEG_QUALITIES = [0.7, 0.55, 0.4];

export interface SourceRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Draws `rect` of `source` into a 512 px wide canvas and encodes it as a JPEG data URL under the
 * API's 120 KB frame limit. Works in content scripts and the service worker (OffscreenCanvas).
 */
export async function encodeKeyframe(
  source: CanvasImageSource,
  rect: SourceRect,
  width = KEYFRAME_WIDTH,
): Promise<string> {
  const height = Math.max(2, Math.round((width * rect.height) / rect.width / 2) * 2);
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas unavailable");
  ctx.drawImage(source, rect.x, rect.y, rect.width, rect.height, 0, 0, width, height);
  let blob: Blob | null = null;
  for (const quality of JPEG_QUALITIES) {
    blob = await canvas.convertToBlob({ type: "image/jpeg", quality });
    if (blob.size <= MAX_FRAME_BYTES) break;
  }
  if (!blob || blob.size > MAX_FRAME_BYTES) throw new Error("Keyframe over 120 KB");
  return blobToDataUrl(blob);
}

export async function blobToDataUrl(blob: Blob): Promise<string> {
  return `data:${blob.type};base64,${bytesToBase64(new Uint8Array(await blob.arrayBuffer()))}`;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}
