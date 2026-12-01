import { useEffect, useMemo, useRef } from "react";
import { lastStartedIndex } from "../lib/scheduler.ts";
import { formatClock, spokenClock, type TranscriptEntry } from "../lib/transcript.ts";

interface Props {
  entries: readonly TranscriptEntry[];
  time: number;
  autoScroll: boolean;
  reducedMotion: boolean;
  onSeek: (seconds: number) => void;
}

/** Dialogue and descriptions in time order; the current line is highlighted and kept in view. */
export function Transcript({ entries, time, autoScroll, reducedMotion, onSeek }: Props) {
  const listRef = useRef<HTMLOListElement>(null);
  const active = useMemo(() => lastStartedIndex(entries, time), [entries, time]);

  useEffect(() => {
    const list = listRef.current;
    if (!autoScroll || !list || active < 0) return;
    // Don't move the list while someone is navigating inside it.
    if (list.contains(document.activeElement)) return;
    const item = list.querySelector<HTMLElement>(`[data-index="${active}"]`);
    if (!item) return;
    list.scrollTo({
      top: item.offsetTop - list.clientHeight / 3,
      behavior: reducedMotion ? "auto" : "smooth",
    });
  }, [active, autoScroll, reducedMotion]);

  return (
    <ol
      ref={listRef}
      aria-label="Transcript"
      className="relative max-h-[32rem] space-y-1 overflow-y-auto rounded-lg border border-slate-700 p-2 lg:max-h-[calc(100vh-12rem)]"
    >
      {entries.map((entry, i) => {
        const isActive = i === active;
        const isDescription = entry.kind === "description";
        return (
          <li key={entry.key} data-index={i} aria-current={isActive ? "true" : undefined}>
            <button
              type="button"
              onClick={() => onSeek(entry.start)}
              title={`Jump to ${formatClock(entry.start)}`}
              className={[
                "transcript-entry",
                isDescription ? "transcript-description" : "",
                isActive ? "transcript-active" : "",
              ].join(" ")}
            >
              <span className="flex items-center gap-2 text-xs">
                <span className="sr-only">Jump to </span>
                <span className="font-mono text-slate-300" aria-hidden="true">
                  {formatClock(entry.start)}
                </span>
                <span className="sr-only">{spokenClock(entry.start)}, </span>
                <span className={isDescription ? "badge-description" : "badge-dialogue"}>
                  {isDescription ? "Description" : "Dialogue"}
                </span>
                {isActive && <span className="font-semibold text-amber-200">Now</span>}
              </span>
              <span className={isDescription ? "mt-1 block italic" : "mt-1 block"}>
                {entry.text}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
