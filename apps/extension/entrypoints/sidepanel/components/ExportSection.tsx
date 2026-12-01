import { useMemo } from "react";
import { needsCapturePermission } from "../../../lib/panel/store.ts";
import { descriptionVtt, vttFilename } from "../../../lib/panel/view.ts";
import { usePanel } from "./context.tsx";
import { Button } from "./ui/button.tsx";
import { Card, CardTitle } from "./ui/card.tsx";

export function ExportSection() {
  const description = usePanel((s) => s.description);
  const exportTrack = usePanel((s) => s.exportTrack);
  const vtt = useMemo(() => descriptionVtt(description), [description]);
  const count = description?.cues.length ?? 0;

  return (
    <Card aria-labelledby="export-heading">
      <CardTitle id="export-heading">Export</CardTitle>
      <p className="mt-2 text-sm text-slate-300">
        {vtt
          ? `Save the ${count} description${count === 1 ? "" : "s"} so far as a WebVTT track for any player that supports kind="descriptions".`
          : "The track can be saved once there are descriptions."}
      </p>
      <Button
        variant="secondary"
        className="mt-3"
        disabled={!vtt || !description}
        onClick={() => {
          if (vtt && description) exportTrack(vttFilename(description), vtt);
        }}
      >
        Download description track (.vtt)
      </Button>
    </Card>
  );
}

/** Shown only when canvas capture failed and the screenshot fallback is refused too. */
export function CapturePermission() {
  const needed = usePanel(needsCapturePermission);
  const error = usePanel((s) => s.frame?.captureError);
  const request = usePanel((s) => s.requestCapturePermission);
  if (!needed) return null;
  return (
    <Card aria-labelledby="capture-heading" className="border-amber-300">
      <CardTitle id="capture-heading">Frames can't be read on this page</CardTitle>
      <p className="mt-2 text-sm text-slate-200">
        This video can't be drawn to a canvas, and taking a screenshot of the tab was refused
        {error ? ` (${error})` : ""}. Allow screenshots of any page so descriptions can see the
        video. Clicking the toolbar icon on this tab also works until you leave it.
      </p>
      <Button className="mt-3" onClick={() => void request()}>
        Allow screenshot capture
      </Button>
    </Card>
  );
}
