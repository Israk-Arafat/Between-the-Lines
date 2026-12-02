# @btl/web

The no-install demo of Between the Lines: a gallery of openly licensed films and NASA lessons, each
with AI audio description that is spoken only in the pauses between lines of dialogue.

**Live:** https://between-the-lines-app.pages.dev (Cloudflare Pages project `between-the-lines-app`,
deployed Tue Dec 1, 2026). This is the canonical URL. The first deploy,
`https://between-the-lines-ehy.pages.dev` (project `between-the-lines`, whose subdomain got a random
suffix because `between-the-lines.pages.dev` was taken), still runs but is no longer updated.

## Pages

- **`/`** hosts a 27-second _Tears of Steel_ sample (0:50–1:17, dialogue and descriptions taking turns, cues from the live track) with a narration toggle, selected films,
  Chrome extension setup, and a live spend counter refreshed every 30 seconds.
- **`/gallery`**: every video in [`public/library.json`](public/library.json) (the showcase
  library, see `docs/showcase.md`) organized into films and NASA videos. Cards show the poster,
  category, running time, and description styles. Credits include each video's source and license.
- **`/watch/:id?mode=essential|cinematic|learning`**: the player. `/watch` is _Tears of Steel_.
  An unknown mode falls back to essential.
  - Videos stream from archive.org (they're over Pages' 25 MB file limit).
  - The description track comes from the library's `trackJsonUrl` on the API; if the API is
    unreachable, the bundled snapshot `public/tracks/<id>.<mode>.json` is used instead.
  - Videos with more than one track get a "Description style" switcher; switching keeps the page,
    updates `?mode=` and announces the new track.
  - Captions are bundled WebVTT, `public/captions/<id>.en.vtt`. Videos without dialogue have no
    captions, so the toggle, the <kbd>C</kbd> shortcut row and the `<track>` are left out.
  - The video's attribution and license link are shown under the player.
  - `CueScheduler` (`src/lib/scheduler.ts`) fires each cue once as playback crosses its start; cues
    skipped by a seek are not spoken. `Narrator` (`src/lib/narrator.ts`) speaks one cue at a time
    (a new cue cancels one still speaking) and `Ducker` lowers the video to 35% until speech ends.
  - Output: the browser's voice (Web Speech API; voice and rate 1.0–1.4 are settings) or "my
    screen reader", which writes each cue to an `aria-live="polite"` region and ducks for the
    cue's gap.
  - A transcript interleaves dialogue and descriptions, highlights the current line, follows
    playback (unless focus is inside it) and seeks on click.
  - Shortcuts: <kbd>D</kbd> description on/off, <kbd>R</kbd> repeat the last description,
    <kbd>C</kbd> captions; each also works as <kbd>Alt</kbd>+<kbd>Shift</kbd>+key, which reaches
    the page from a screen reader's browse mode. Playback settings can turn off single-letter
    shortcuts.

Settings persist in `localStorage`. The API base URL can be overridden with `VITE_API_URL`.

## Bundled library assets

`pnpm --filter @btl/web bundle-library` (Node 24 runs the TypeScript directly) fills `public/`
from `library.json`:

- `captions/<id>.en.vtt`: each `subtitleUrl` SRT converted to WebVTT (`subtitlesToVtt` in
  `src/lib/library.ts`, using `@btl/core`'s `parseSubtitles`), falling back to `media/<id>.en.srt`.
  The _Tears of Steel_ captions are never regenerated (download.blender.org is blocked on some
  networks).
- `tracks/<id>.<mode>.json`: every track, fetched from the API and checked against its cue count.
- `posters/<id>.webp`: a 480×270 frame (≈2–19 KB) from `media/<id>.mp4` with the batch scripts'
  ffmpeg (or `FFMPEG`); skipped if the video isn't downloaded.

Existing files are kept unless `--force`. The homepage's credited film excerpt, still, and
offset captions are in `public/demo/`.

## Accessibility

Semantic landmarks and headings, a skip link, labeled controls, visible focus, focus moved to the
new page's heading on navigation, high-contrast light theme, and `prefers-reduced-motion` respected
(no transitions, instant transcript scrolling). Each gallery card is one link (its title, stretched
over the card), so the grid is one tab stop per video. `pnpm --filter @btl/web a11y [baseUrl]` runs
axe-core (WCAG 2.2 A/AA + best practices) on the landing page, the gallery, three player pages and
a missing video through an installed Edge or Chrome; on Dec 1 it reported 0 violations locally and
on the live site.

## Develop and deploy

```powershell
pnpm --filter @btl/web dev        # http://localhost:5173 (the API allows localhost origins)
pnpm --filter @btl/web build
pnpm --filter @btl/web preview    # http://localhost:4173, then: pnpm --filter @btl/web a11y
pnpm --filter @btl/web run deploy # vite build + wrangler pages deploy to project between-the-lines-app
```

### Production deployment

After lint, type checks, tests, and builds pass, a push to `main` deploys the web build to
<https://between-the-lines-app.pages.dev/>. The deployment step is in the
[CI workflow](../../.github/workflows/ci.yml).

Add two GitHub Actions repository secrets to enable the deployment:

- `CLOUDFLARE_ACCOUNT_ID` for the Cloudflare account that owns `between-the-lines-app`.
- `CLOUDFLARE_API_TOKEN` with **Account → Cloudflare Pages → Edit** for that account.

See [Cloudflare's CI setup guide](https://developers.cloudflare.com/pages/how-to/use-direct-upload-with-continuous-integration/)
for where to find the account ID and create the token.

Pure logic (scheduling, ducking, transcript, library parsing, mode selection, SRT→WebVTT, routes)
is tested with Vitest in `test/`; run `pnpm test` from the repo root.

Video credits are in the gallery and on each player page; for example _Tears of Steel_ © Blender
Foundation | mango.blender.org, licensed [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).
