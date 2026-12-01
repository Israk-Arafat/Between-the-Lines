import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "wxt";

export default defineConfig({
  modules: ["@wxt-dev/module-react"],
  manifest: {
    name: "Between the Lines",
    description: "Audio description that fits between the lines of dialogue.",
    permissions: ["sidePanel", "storage", "tts"],
  },
  vite: () => ({
    plugins: [tailwindcss()],
  }),
});
