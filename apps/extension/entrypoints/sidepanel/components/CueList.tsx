import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  buildCueList,
  CUE_STATE_LABEL,
  type CueItem,
  type CueState,
  currentCueIndex,
  formatTime,
  spokenTime,
} from "../../../lib/panel/view.ts";
import { cn } from "../../../lib/utils.ts";
import { usePanel } from "./context.tsx";
import { Badge } from "./ui/badge.tsx";
import { Card, CardTitle } from "./ui/card.tsx";

const STATE_CLASS: Record<CueState, string> = {
  speaking: "text-sky-200",
  spoken: "text-emerald-200",
  "skipped-late": "text-amber-200",
  "skipped-overlap": "text-amber-200",
  "skipped-rate": "text-amber-200",
  interrupted: "text-rose-200",
  "paused-description": "text-violet-200",
  upcoming: "text-slate-300",
};

const prefersReducedMotion = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

function CueRow({
  item,
  current,
  tabbable,
  onSeek,
  onFocus,
}: {
  item: CueItem;
  current: boolean;
  tabbable: boolean;
  onSeek: (time: number) => void;
  onFocus: () => void;
}) {
  const description = item.kind !== "dialogue";
  return (
    <li data-current={current || undefined}>
      <button
        type="button"
        data-cue={item.key}
        tabIndex={tabbable ? 0 : -1}
        onFocus={onFocus}
        onClick={() => onSeek(item.start)}
        aria-current={current ? "true" : undefined}
        className={cn(
          "block w-full rounded-md border-l-4 px-3 py-2 text-left text-sm hover:bg-slate-800",
          description ? "border-amber-300/80 text-amber-50" : "border-transparent text-slate-100",
          current && "bg-slate-800 ring-2 ring-amber-300",
        )}
      >
        <span className="flex flex-wrap items-center gap-2">
          <span aria-hidden="true" className="font-mono text-xs text-slate-300">
            {formatTime(item.start)}
          </span>
          <span className="sr-only">{spokenTime(item.start)}:</span>
          <Badge tone={description ? "description" : "dialogue"}>
            {description ? "Description" : "Dialogue"}
          </Badge>
          {item.kind === "description" && (
            <span className={cn("text-xs font-semibold", STATE_CLASS[item.state])}>
              {item.pause && item.state === "speaking"
                ? "Paused for description: speaking now"
                : CUE_STATE_LABEL[item.state]}
              {item.pause?.seconds !== undefined ? ` · ${item.pause.seconds.toFixed(1)} s` : ""}
              {item.pause?.cancelled ? " · cancelled" : ""}
              {item.source === "cache" ? " · cached" : ""}
            </span>
          )}
        </span>
        <span className="mt-1 block">
          {item.kind === "pending" ? (
            <span className="text-slate-300 italic">Writing a description…</span>
          ) : (
            item.text
          )}
        </span>
      </button>
    </li>
  );
}

export function CueList() {
  const caption = usePanel((s) => s.caption);
  const description = usePanel((s) => s.description);
  const narration = usePanel((s) => s.narration);
  const showDialogue = usePanel((s) => s.showDialogue);
  const setShowDialogue = usePanel((s) => s.setShowDialogue);
  const time = usePanel((s) =>
    s.playback && !s.playback.ad && s.playback.videoId === s.description?.videoId
      ? s.playback.time
      : null,
  );
  const seek = usePanel((s) => s.seek);
  const speaking = usePanel((s) => s.narration?.speaking ?? null);

  const items = useMemo(
    () => buildCueList(caption, description, narration, { dialogue: showDialogue }),
    [caption, description, narration, showDialogue],
  );
  const current = currentCueIndex(items, time);
  const descriptions = items.filter((i) => i.kind === "description").length;

  const listRef = useRef<HTMLDivElement>(null);
  // Roving tabindex: the list is one tab stop (the focused cue, else the current one); arrow
  // keys move between cues, so keyboard users don't tab through every line to reach settings.
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const tabbableKey =
    (focusedKey && items.some((i) => i.key === focusedKey) ? focusedKey : null) ??
    items[current]?.key ??
    items[0]?.key;
  const onKeyDown = (event: KeyboardEvent<HTMLOListElement>) => {
    const buttons = [...(listRef.current?.querySelectorAll<HTMLElement>("[data-cue]") ?? [])];
    const at = buttons.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    const page = 5;
    const next = {
      ArrowDown: at + 1,
      ArrowUp: at - 1,
      PageDown: at + page,
      PageUp: at - page,
      Home: 0,
      End: buttons.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    buttons[Math.max(0, Math.min(buttons.length - 1, next))]?.focus();
  };

  // Keep the current cue in view without moving focus or scrolling the rest of the panel.
  useEffect(() => {
    const box = listRef.current;
    if (!box || current < 0 || box.contains(document.activeElement)) return;
    const row = box.querySelector<HTMLElement>("[data-current]");
    if (!row) return;
    // The box is positioned, so it is the rows' offsetParent.
    const top = row.offsetTop;
    if (top < box.scrollTop || top + row.offsetHeight > box.scrollTop + box.clientHeight) {
      box.scrollTo({
        top: Math.max(0, top - box.clientHeight / 3),
        behavior: prefersReducedMotion() ? "auto" : "smooth",
      });
    }
  }, [current]);

  return (
    <Card aria-labelledby="cues-heading">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <CardTitle id="cues-heading">Cues</CardTitle>
        <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-100">
          <input
            type="checkbox"
            className="size-4 accent-amber-300"
            checked={showDialogue}
            onChange={(e) => setShowDialogue(e.target.checked)}
          />
          Show dialogue
        </label>
      </div>
      {speaking && (
        <p className="mt-2 rounded-md bg-sky-950 px-3 py-2 text-sm text-sky-100">
          <span className="font-semibold">
            {speaking.repeat
              ? "Repeating: "
              : speaking.pause
                ? "Paused for description: "
                : "Speaking: "}
          </span>
          {speaking.text}
        </p>
      )}
      <p className="mt-2 text-sm text-slate-300">
        {description
          ? `${descriptions} description${descriptions === 1 ? "" : "s"} so far. Choose a cue to jump the video there; arrow keys move between cues.`
          : "Descriptions appear here as the video plays."}
      </p>
      {items.length > 0 && (
        <div ref={listRef} className="relative mt-3 max-h-[45vh] overflow-y-auto pr-1">
          <ol
            aria-label="Description and dialogue cues"
            className="space-y-1"
            onKeyDown={onKeyDown}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) setFocusedKey(null);
            }}
          >
            {items.map((item, i) => (
              <CueRow
                key={item.key}
                item={item}
                current={i === current}
                tabbable={item.key === tabbableKey}
                onSeek={(t) => void seek(t)}
                onFocus={() => setFocusedKey(item.key)}
              />
            ))}
          </ol>
        </div>
      )}
    </Card>
  );
}
