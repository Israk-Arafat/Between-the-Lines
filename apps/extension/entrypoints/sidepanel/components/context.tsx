import { createContext, type ReactNode, useContext } from "react";
import { useStore } from "zustand";
import type { PanelState, PanelStore } from "../../../lib/panel/store.ts";

const PanelContext = createContext<PanelStore | null>(null);

export function PanelProvider({ store, children }: { store: PanelStore; children: ReactNode }) {
  return <PanelContext.Provider value={store}>{children}</PanelContext.Provider>;
}

export function usePanel<T>(selector: (state: PanelState) => T): T {
  const store = useContext(PanelContext);
  if (!store) throw new Error("usePanel needs a PanelProvider");
  return useStore(store, selector);
}
