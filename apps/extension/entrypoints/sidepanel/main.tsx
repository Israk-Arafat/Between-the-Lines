import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createPanelStore, type PanelStore } from "@/lib/panel/store";
import { App } from "./App.tsx";
import { PanelProvider } from "./components/context.tsx";
import { connectPanel, createBrowserApi } from "./connect.ts";
import "./style.css";

const root = document.getElementById("root");
if (!root) throw new Error("#root not found");

const api = createBrowserApi(() => store);
const store: PanelStore = createPanelStore(api);
void connectPanel(store, api).catch((error) => console.error("[BTL panel]", error));

createRoot(root).render(
  <StrictMode>
    <PanelProvider store={store}>
      <App />
    </PanelProvider>
  </StrictMode>,
);
