import {
  readTranscriptRows,
  TRANSCRIPT_LAYOUTS,
  type TranscriptRow,
} from "@/lib/captions/transcript";

const ROW_SELECTOR = TRANSCRIPT_LAYOUTS.map((l) => l.row).join(", ");
const PANEL_SELECTOR = "ytd-engagement-panel-section-list-renderer";
const EXPANDED = "ENGAGEMENT_PANEL_VISIBILITY_EXPANDED";
const HIDDEN = "ENGAGEMENT_PANEL_VISIBILITY_HIDDEN";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function findShowTranscriptButton(): HTMLElement | null {
  const direct = document.querySelector<HTMLElement>(
    "ytd-video-description-transcript-section-renderer button",
  );
  if (direct) return direct;
  for (const el of document.querySelectorAll<HTMLElement>("button, tp-yt-paper-item")) {
    const label = `${el.getAttribute("aria-label") ?? ""} ${el.textContent ?? ""}`;
    if (/show transcript/i.test(label)) return el;
  }
  return null;
}

function transcriptPanel(): HTMLElement | null {
  const row = document.querySelector(ROW_SELECTOR);
  return (
    row?.closest<HTMLElement>(PANEL_SELECTOR) ??
    document.querySelector<HTMLElement>(`${PANEL_SELECTOR}[target-id*="transcript"]`)
  );
}

function scrollParent(el: Element | null): HTMLElement | null {
  for (let node = el?.parentElement; node; node = node.parentElement) {
    if (node.scrollHeight > node.clientHeight + 4) {
      const { overflowY } = getComputedStyle(node);
      if (overflowY === "auto" || overflowY === "scroll") return node;
    }
  }
  return null;
}

async function waitFor<T>(
  read: () => T | null | undefined,
  timeoutMs: number,
  signal: AbortSignal,
): Promise<T | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline && !signal.aborted) {
    const value = read();
    if (value) return value;
    await sleep(200);
  }
  return null;
}

export interface TranscriptPanelOptions {
  signal: AbortSignal;
  /** True once the panel's get_transcript response has been captured, so the DOM isn't needed. */
  captured: () => boolean;
}

/**
 * Opens "Show transcript", scrolls the panel until every row has rendered, reads the rows and
 * closes the panel again (unless the user already had it open). Returns no rows if the video
 * has no transcript, or if the get_transcript response was captured while opening.
 */
export async function readTranscriptPanel({
  signal,
  captured,
}: TranscriptPanelOptions): Promise<TranscriptRow[]> {
  const wasOpen = transcriptPanel()?.getAttribute("visibility") === EXPANDED;
  if (!wasOpen) {
    const button = findShowTranscriptButton();
    if (!button) return [];
    button.click();
  }

  try {
    const first = await waitFor<Element | "captured">(
      () => (captured() ? "captured" : document.querySelector(ROW_SELECTOR)),
      8000,
      signal,
    );
    if (!first || first === "captured") return [];
    await sleep(500);

    const scroller = scrollParent(document.querySelector(ROW_SELECTOR));
    let count = -1;
    for (let stable = 0; stable < 3 && !signal.aborted && !captured(); ) {
      const now = document.querySelectorAll(ROW_SELECTOR).length;
      stable = now === count ? stable + 1 : 0;
      count = now;
      if (scroller) scroller.scrollTop = scroller.scrollHeight;
      await sleep(300);
    }
    if (scroller) scroller.scrollTop = 0;
    return readTranscriptRows(transcriptPanel() ?? document);
  } finally {
    if (!wasOpen) closePanel();
  }
}

function closePanel(): void {
  const panel = transcriptPanel();
  if (!panel) return;
  const close = panel.querySelector<HTMLElement>(
    '#visibility-button button, button[aria-label*="Close" i]',
  );
  if (close) close.click();
  else panel.setAttribute("visibility", HIDDEN);
}
