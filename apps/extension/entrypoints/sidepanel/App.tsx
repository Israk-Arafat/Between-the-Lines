import { useEffect, useRef } from "react";
import { panelStatus } from "../../lib/panel/view.ts";
import { CostMeter, NarrationStats } from "./components/CostMeter.tsx";
import { CueList } from "./components/CueList.tsx";
import { usePanel } from "./components/context.tsx";
import { CapturePermission, ExportSection } from "./components/ExportSection.tsx";
import { PanelHeader } from "./components/PanelHeader.tsx";
import { SettingsPanel } from "./components/SettingsPanel.tsx";

export function App() {
  const onVideoPage = usePanel((s) => s.onVideoPage);
  const tabReady = usePanel((s) => s.tabReady);
  const enabled = usePanel((s) => s.settings.enabled);
  const caption = usePanel((s) => s.caption);
  const description = usePanel((s) => s.description);
  const apiStatus = usePanel((s) => s.apiStatus);
  const announcement = usePanel((s) => s.announcement);
  const announce = usePanel((s) => s.announce);
  const status = panelStatus({ onVideoPage, tabReady, enabled, caption, description, apiStatus });

  // Announce status changes (not every cue) to screen readers; skip the first render.
  const lastStatus = useRef<string | null>(null);
  useEffect(() => {
    if (lastStatus.current !== null && lastStatus.current !== status.label) {
      announce(`Status: ${status.label}.`);
    }
    lastStatus.current = status.label;
  }, [status.label, announce]);

  return (
    <div className="mx-auto max-w-xl">
      <PanelHeader status={status} />
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
        data-testid="announcer"
      >
        {announcement}
      </div>
      <main className="space-y-4 p-4">
        <CapturePermission />
        {onVideoPage && <CueList />}
        {onVideoPage && <NarrationStats />}
        <CostMeter />
        <SettingsPanel />
        {onVideoPage && <ExportSection />}
      </main>
    </div>
  );
}
