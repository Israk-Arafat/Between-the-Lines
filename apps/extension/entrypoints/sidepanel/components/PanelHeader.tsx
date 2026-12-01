import { type PanelStatus, shortcutKeys } from "../../../lib/panel/view.ts";
import { usePanel } from "./context.tsx";
import { Badge } from "./ui/badge.tsx";
import { Kbd, Label } from "./ui/form.tsx";
import { Switch } from "./ui/switch.tsx";

export function Keys({ shortcut }: { shortcut: string | undefined }) {
  const keys = shortcutKeys(shortcut);
  if (keys.length === 0) return <span className="text-sm text-slate-300">Not set</span>;
  return (
    <span className="inline-flex items-center gap-0.5">
      {keys.map((key, i) => (
        <span key={key} className="inline-flex items-center gap-0.5">
          {i > 0 && (
            <span aria-hidden="true" className="text-xs text-slate-300">
              +
            </span>
          )}
          <Kbd>{key}</Kbd>
        </span>
      ))}
    </span>
  );
}

export function StatusBadge({ status }: { status: PanelStatus }) {
  return (
    <Badge tone={status.tone} data-testid="status-badge" data-status={status.kind}>
      {status.tone === "busy" && (
        <span
          aria-hidden="true"
          className="size-2 rounded-full bg-slate-950 motion-safe:animate-pulse"
        />
      )}
      {status.label}
    </Badge>
  );
}

export function PanelHeader({ status }: { status: PanelStatus }) {
  const title = usePanel((s) => (s.onVideoPage ? s.caption?.title : null));
  const enabled = usePanel((s) => s.settings.enabled);
  const updateSettings = usePanel((s) => s.updateSettings);
  const toggleKeys = usePanel(
    (s) => s.shortcuts.find((c) => c.name === "toggle-descriptions")?.shortcut,
  );

  return (
    <header className="space-y-3 border-b border-slate-700 px-4 pt-4 pb-3">
      <div className="flex items-start justify-between gap-3">
        <h1 className="text-lg leading-tight font-bold text-white">Between the Lines</h1>
        <StatusBadge status={status} />
      </div>
      {title && (
        <p className="text-sm text-slate-200">
          <span className="sr-only">Video: </span>
          <span className="line-clamp-2 font-medium" data-testid="video-title">
            {title}
          </span>
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Switch
          id="descriptions-enabled"
          checked={enabled}
          onCheckedChange={(checked) => void updateSettings({ enabled: checked })}
          aria-describedby="status-detail"
          aria-keyshortcuts={shortcutKeys(toggleKeys).join("+") || undefined}
        />
        <Label htmlFor="descriptions-enabled">Audio descriptions</Label>
        <Keys shortcut={toggleKeys} />
      </div>
      <p id="status-detail" className="text-sm text-slate-300">
        {status.detail}
      </p>
    </header>
  );
}
