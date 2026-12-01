# @btl/web

The no-install demo of Between the Lines: _Tears of Steel_ with AI audio description that is
spoken only in the pauses between lines of dialogue.

**Live:** https://between-the-lines-ehy.pages.dev (Cloudflare Pages, deployed Tue Dec 1, 2026)

## Pages

- **`/`**: the pitch (professional audio description ≈ $15/min, Between the Lines ≈ $0.001/min),
  a live counter from `GET /v1/budget` (refreshed every 30 s), how it works, and the batch results
  from `docs/batch-results.md`.
- **`/watch`**: the player.
  - The film streams from archive.org (76 MB is over Pages' 25 MB file limit). Captions are the
    official English subtitles, bundled as `public/tears-of-steel.en.vtt`.
  - The description track comes from `GET /v1/tracks/tears-of-steel?mode=essential`; if the API is
    unreachable, the bundled snapshot `public/tears-of-steel.essential.json` is used instead.
  - `CueScheduler` (`src/lib/scheduler.ts`) fires each cue once as playback crosses its start; cues
    skipped by a seek are not spoken. `Narrator` (`src/lib/narrator.ts`) speaks one cue at a time
    (a new cue cancels one still speaking) and `Ducker` lowers the film to 35% until speech ends.
  - Output: the browser's voice (Web Speech API; voice and rate 1.0–1.4 are settings) or "my
    screen reader", which writes each cue to an `aria-live="polite"` region and ducks for the
    cue's gap.
  - A transcript interleaves dialogue and descriptions, highlights the current line, follows
    playback (unless focus is inside it) and seeks on click.
  - Shortcuts: <kbd>D</kbd> description on/off, <kbd>R</kbd> repeat the last description,
    <kbd>C</kbd> captions; each also works as <kbd>Alt</kbd>+<kbd>Shift</kbd>+key, which reaches
    the page from a screen reader's browse mode.

Settings persist in `localStorage`. The API base URL can be overridden with `VITE_API_URL`.

## Accessibility

Semantic landmarks and headings, a skip link, labeled controls, visible focus, focus moved to the
new page's heading on navigation, high-contrast dark theme, and `prefers-reduced-motion` respected
(no transitions, instant transcript scrolling). `pnpm --filter @btl/web a11y [baseUrl]` runs axe-core
(WCAG 2.2 A/AA + best practices) on both pages through an installed Edge or Chrome; on Dec 1 it
reported 0 violations locally and on the live site.

## Develop and deploy

```powershell
pnpm --filter @btl/web dev        # http://localhost:5173 (the API allows localhost origins)
pnpm --filter @btl/web build
pnpm --filter @btl/web preview    # http://localhost:4173, then: pnpm --filter @btl/web a11y
pnpm --filter @btl/web run deploy # vite build + wrangler pages deploy to project between-the-lines
```

Pure logic (scheduling, ducking, transcript) is tested with Vitest in `test/`; run `pnpm test`
from the repo root.

_Tears of Steel_ © Blender Foundation | mango.blender.org, licensed
[CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).
