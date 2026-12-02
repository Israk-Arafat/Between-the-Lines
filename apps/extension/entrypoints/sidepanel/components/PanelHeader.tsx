import { type PanelStatus, shortcutKeys } from "../../../lib/panel/view.ts";
import { usePanel } from "./context.tsx";
import { Badge } from "./ui/badge.tsx";
import { Kbd, Label } from "./ui/form.tsx";
import { Switch } from "./ui/switch.tsx";

export function Keys({ shortcut }: { shortcut: string | undefined }) {
  const keys = shortcutKeys(shortcut);
  if (keys.length === 0) return <span className="text-sm text-muted">Not set</span>;
  return (
    <span className="inline-flex items-center gap-0.5">
      {keys.map((key, i) => (
        <span key={key} className="inline-flex items-center gap-0.5">
          {i > 0 && (
            <span aria-hidden="true" className="text-xs text-muted">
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
          className="size-2 rounded-full bg-forest-deep motion-safe:animate-pulse"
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
    <header className="space-y-3 border-b border-edge bg-panel px-4 py-4">
      <div className="flex items-center gap-2.5">
        <img src="/icon/32.png" alt="" width={30} height={30} />
        <h1 className="font-display text-[1.375rem] leading-tight font-bold tracking-tight">
          Between the Lines
        </h1>
      </div>
      {title && (
        <p className="font-display text-xl leading-tight">
          <span className="sr-only">Video: </span>
          <span className="line-clamp-2 font-medium" data-testid="video-title">
            {title}
          </span>
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg bg-sage px-3 py-2">
        <Label htmlFor="descriptions-enabled" className="py-1">
          Audio descriptions
        </Label>
        <Switch
          id="descriptions-enabled"
          checked={enabled}
          onCheckedChange={(checked) => void updateSettings({ enabled: checked })}
          aria-describedby="status-detail"
          aria-keyshortcuts={shortcutKeys(toggleKeys).join("+") || undefined}
        />
      </div>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <StatusBadge status={status} />
        <p id="status-detail" className="min-w-0 text-sm text-muted">
          {status.detail}
        </p>
      </div>
    </header>
  );
}
