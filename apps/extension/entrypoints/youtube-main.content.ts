import {
  type CapturedResponse,
  type MainToIsolated,
  readIsolatedMessage,
  toIsolated,
} from "@/lib/captions/bridge";
import { installNetworkHook } from "@/lib/captions/hook";
import { enableCaptionsBriefly, getPlayer, readVideoInfo } from "@/lib/captions/player";

/** Recent captures, replayed when the isolated script (re)connects after the player fetched. */
const REPLAY_LIMIT = 6;

export default defineContentScript({
  matches: ["*://www.youtube.com/*", "*://m.youtube.com/*"],
  world: "MAIN",
  runAt: "document_start",
  main() {
    const recent: CapturedResponse[] = [];
    const post = (msg: MainToIsolated) => window.postMessage(toIsolated(msg), location.origin);

    installNetworkHook((type, url, body) => {
      const capture: CapturedResponse = { type, url: new URL(url, location.href).href, body };
      recent.push(capture);
      if (recent.length > REPLAY_LIMIT) recent.shift();
      post(capture);
    });

    const postVideo = () => {
      const player = getPlayer();
      if (player?.classList.contains("ad-showing")) return;
      const info = player && readVideoInfo(player);
      if (info) post(info);
    };

    for (const event of ["yt-navigate-finish", "yt-page-data-updated", "yt-player-updated"]) {
      document.addEventListener(event, () => setTimeout(postVideo, 0));
    }
    document.addEventListener("loadedmetadata", postVideo, true);

    window.addEventListener("message", (event) => {
      if (event.source !== window) return;
      const msg = readIsolatedMessage(event.data);
      if (!msg) return;
      if (msg.type === "sync") {
        postVideo();
        for (const capture of recent) post(capture);
        return;
      }
      const player = getPlayer();
      const info = player && readVideoInfo(player);
      if (!info || info.videoId !== msg.videoId) {
        post({ type: "enable-result", videoId: msg.videoId, status: "no-player" });
        return;
      }
      const outcome = enableCaptionsBriefly(player, msg.holdMs, msg.method);
      const { videoId } = msg;
      if (outcome.status !== "requested") {
        post({
          type: "enable-result",
          videoId,
          status: outcome.status,
          ...(outcome.detail ? { detail: outcome.detail } : {}),
        });
        return;
      }
      const { track, wasOn } = outcome;
      post({
        type: "enable-result",
        videoId,
        status: "requested",
        detail: `${msg.method}: ${track.languageCode}${track.kind === "asr" ? " (asr)" : ""}; captions were ${wasOn ? "on" : "off"}`,
      });
      outcome.restore.then((on) =>
        post({
          type: "enable-result",
          videoId,
          status: "restored",
          detail: `captions ${on ? "on" : "off"}`,
        }),
      );
    });
  },
});
