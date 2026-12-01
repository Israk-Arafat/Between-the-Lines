import type { CaptionState } from "@/lib/captions/store";

const fmt = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;

/** Debug-only overlay (dev builds or WXT_BTL_DEBUG=true) showing what caption capture found. */
export function createDebugOverlay() {
  const box = document.createElement("div");
  box.id = "btl-caption-debug";
  box.setAttribute("aria-hidden", "true");
  Object.assign(box.style, {
    position: "fixed",
    left: "8px",
    bottom: "8px",
    zIndex: "2147483647",
    maxWidth: "420px",
    padding: "8px 10px",
    font: "12px/1.4 ui-monospace, monospace",
    color: "#fff",
    background: "rgba(0, 0, 0, 0.8)",
    borderRadius: "6px",
    pointerEvents: "none",
    whiteSpace: "pre-wrap",
  });

  const mount = () => {
    if (!box.isConnected) (document.body ?? document.documentElement).append(box);
  };

  return {
    render(state: CaptionState | null) {
      mount();
      if (!state) {
        box.textContent = "BTL captions: not a video page";
        box.dataset.btlState = "";
        return;
      }
      const gapSeconds = state.gaps.reduce((sum, g) => sum + (g.end - g.start), 0);
      const track = state.track
        ? `${state.track.lang}${state.track.asr ? " asr" : " manual"}${state.track.translatedTo ? ` → ${state.track.translatedTo}` : ""}`
        : "-";
      box.textContent = [
        `BTL captions · ${state.videoId}`,
        `source: ${state.source} (${state.status}) · track: ${track}`,
        `duration: ${fmt(state.duration)} · cues: ${state.cues.length} · gaps: ${state.gaps.length} (${gapSeconds.toFixed(0)}s)`,
        ...state.gaps
          .slice(0, 3)
          .map((g) => `  ${g.id} ${fmt(g.start)}–${fmt(g.end)} ≤${g.maxWords}w`),
      ].join("\n");
      box.dataset.btlState = JSON.stringify({
        videoId: state.videoId,
        title: state.title,
        duration: state.duration,
        source: state.source,
        status: state.status,
        track: state.track ?? null,
        cues: state.cues.length,
        gaps: state.gaps.length,
        gapSeconds: Math.round(gapSeconds),
        firstCue: state.cues[0]?.text ?? null,
      });
    },
  };
}
