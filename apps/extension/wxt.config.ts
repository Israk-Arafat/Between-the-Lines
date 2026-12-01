import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "wxt";

export default defineConfig({
  modules: ["@wxt-dev/module-react"],
  manifest: {
    name: "Between the Lines",
    description: "Audio description that fits between the lines of dialogue.",
    permissions: ["sidePanel", "storage", "tts"],
    // YouTube for the captureVisibleTab frame fallback; the API (deployed and local) for describe.
    host_permissions: [
      "*://www.youtube.com/*",
      "https://between-the-lines-api.nhnihal100200.workers.dev/*",
      "http://localhost:8787/*",
      "http://127.0.0.1:8787/*",
    ],
  },
  vite: () => ({
    plugins: [tailwindcss()],
  }),
});
