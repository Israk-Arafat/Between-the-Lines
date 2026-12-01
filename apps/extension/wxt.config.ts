import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "wxt";

export default defineConfig({
  modules: ["@wxt-dev/module-react"],
  manifest: {
    name: "Between the Lines",
    description: "Audio description that fits between the lines of dialogue.",
    // Clicking the toolbar icon opens the side panel (see background.ts).
    action: {
      default_title: "Open Between the Lines",
      default_icon: { 16: "icon/16.png", 32: "icon/32.png", 48: "icon/48.png" },
    },
    // activeTab (granted by clicking the toolbar icon) or the optional <all_urls> lets the
    // captureVisibleTab frame fallback run; YouTube and the API hosts are always needed.
    permissions: ["sidePanel", "storage", "tts", "activeTab"],
    optional_host_permissions: ["<all_urls>"],
    host_permissions: [
      "*://www.youtube.com/*",
      "https://between-the-lines-api.nhnihal100200.workers.dev/*",
      "http://localhost:8787/*",
      "http://127.0.0.1:8787/*",
    ],
    commands: {
      "toggle-descriptions": {
        suggested_key: { default: "Alt+Shift+D" },
        description: "Turn audio descriptions on or off",
      },
      // Chrome reserves Alt+Shift+R (and Alt+Shift+P) and silently leaves such a command unbound.
      "repeat-description": {
        suggested_key: { default: "Alt+Shift+L" },
        description: "Repeat the last audio description",
      },
    },
  },
  vite: () => ({
    plugins: [tailwindcss()],
  }),
  // `pnpm extension:zip` → .output/between-the-lines-<version>-chrome.zip, for judges to load unpacked.
  zip: {
    artifactTemplate: "between-the-lines-{{version}}-{{browser}}.zip",
  },
});
