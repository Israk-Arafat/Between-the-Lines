import type { Gap } from "@btl/core";
import type { DescriptionState } from "@/lib/describe/session";
import type { DescribeResultEvent } from "@/lib/messaging";

const fmt = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;

/** Debug-only box above the caption overlay: description status, cues and per-call timings. */
export function createDescribeDebug() {
  const box = document.createElement("div");
  box.id = "btl-describe-debug";
  box.setAttribute("aria-hidden", "true");
  Object.assign(box.style, {
    position: "fixed",
    left: "8px",
    bottom: "150px",
    zIndex: "2147483647",
    maxWidth: "420px",
    padding: "8px 10px",
    font: "12px/1.4 ui-monospace, monospace",
    color: "#fff",
    background: "rgba(20, 0, 60, 0.85)",
    borderRadius: "6px",
    pointerEvents: "none",
    whiteSpace: "pre-wrap",
  });
  const results: Array<DescribeResultEvent & { at: number }> = [];
  const sentGaps = new Map<string, Gap>();
  let last: DescriptionState | null = null;
  let frameSource = "canvas";
  let keyframes = 0;

  const render = () => {
    if (!box.isConnected) (document.body ?? document.documentElement).append(box);
    const state = last;
    if (!state) {
      box.textContent = "BTL describe: idle";
      box.dataset.btlState = "";
      return;
    }
    const lastResult = results.at(-1);
    box.textContent = [
      `BTL describe · ${state.mode} · ${state.status} · cache ${state.cache}`,
      `cues ${state.cues.length} · pending ${state.pending.join(",") || "-"} · calls ${state.calls}`,
      `spent $${state.spentUsd.toFixed(5)} · frames ${frameSource} (${keyframes} keyframes)`,
      lastResult
        ? `last call ${lastResult.latencyMs} ms, lead ${lastResult.leadSeconds.toFixed(1)} s`
        : "",
      state.lastError ? `error: ${state.lastError.code} ${state.lastError.message}` : "",
      ...state.cues.slice(-3).map((c) => `  ${fmt(c.start)} [${c.source}] ${c.text}`),
    ]
      .filter(Boolean)
      .join("\n");
    box.dataset.btlState = JSON.stringify({
      ...state,
      results,
      sentGaps: [...sentGaps.values()],
      frameSource,
      keyframes,
    });
  };

  return {
    render(state: DescriptionState | null) {
      if (state?.videoId !== last?.videoId) {
        results.length = 0;
        sentGaps.clear();
      }
      last = state && structuredClone(state);
      render();
    },
    result(result: DescribeResultEvent) {
      results.push({ ...result, at: Date.now() });
      render();
    },
    /** Gaps sent for describing, with their word budgets. */
    sent(gaps: readonly Gap[]) {
      for (const g of gaps) sentGaps.set(g.id, g);
    },
    frames(source: string, count: number) {
      if (source === frameSource && count === keyframes) return;
      frameSource = source;
      keyframes = count;
      render();
    },
  };
}
