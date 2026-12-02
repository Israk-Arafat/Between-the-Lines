<p align="center"><img src="assets/logo/logo.svg" alt="" width="128" height="128"></p>

<h1 align="center">Between the Lines</h1>

<p align="center"><strong>Audio description, between the lines.</strong></p>

Blind and low-vision viewers miss everything a video shows but doesn't say. Professional audio
description costs about **$15 per minute**, so almost no online video has it. Between the Lines
writes it with Meta's **Muse Ember** for about **$0.001 per minute** and speaks each description
only in the pauses between lines of dialogue, on YouTube (Chrome extension) and in a no-install web
player.

## Try it in 30 seconds

- **Web demo (no install):** https://between-the-lines-app.pages.dev. Click **Play sample**
  to hear a 27-second excerpt from _Tears of Steel_ where dialogue and descriptions take turns, or
  **Watch the full film** to open the player.
- **Gallery:** https://between-the-lines-app.pages.dev/gallery, 26 openly licensed videos with
  finished description tracks. Start with the "Best demos" row: _Steamboat Willie_, _Coffee Run_,
  _One Week_ and a Blender tutorial that pauses for descriptions the host leaves no room for.
- **Chrome extension for YouTube:**
  1. Download `between-the-lines-extension-1.0.0.zip` from
     [Releases](https://github.com/Israk-Arafat/Between-the-Lines/releases/latest) and unzip it.
  2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and choose the
     unzipped folder.
  3. Open a YouTube video with captions (try
     [_Tears of Steel_](https://www.youtube.com/watch?v=R6MlUcmOul8)) and click the **B** icon in
     the toolbar to open the side panel.

| Shortcut            | Extension       | Web player       |
| ------------------- | --------------- | ---------------- |
| Descriptions on/off | Alt+Shift+D     | D or Alt+Shift+D |
| Repeat the last one | Alt+Shift+L     | R or Alt+Shift+R |
| Captions            | (YouTube's own) | C                |

The extension uses L for repeat because Chrome reserves Alt+Shift+R for itself. Change
shortcuts at `chrome://extensions/shortcuts`.

## How it works

```mermaid
flowchart LR
  YT["YouTube or web player"] --> CAP["Captions"]
  YT --> KF["Scene-change keyframes"]
  CAP --> GAPS["Gaps + word budgets"]
  GAPS --> API["API worker"]
  KF --> API
  API --> GUARD["$9 budget guard"]
  API --> EMBER["Muse Ember"]
  API --> CACHE["Shared track cache"]
  API --> FIT["Word-budget check"]
  FIT --> SPEAK["Speech + ducking"]
  FIT --> SR["Screen reader"]
```

1. **Captions → gaps (free).** The dialogue timings give every silence and a word budget for it
   (2.5 words per second, after 0.2 s of padding on each side).
2. **Keyframes (free).** A tiny thumbnail diff and perceptual hash pick scene changes, so only new
   shots are sent, as 512 px JPEGs.
3. **Muse Ember.** One call describes up to 4 gaps with their keyframes, the recent cues and a
   registry of who is who. The style guide and few-shot examples form a stable, cached prefix; the
   answer is structured output checked with Zod.
4. **Word-budget enforcement.** A cue that is too long is retried once with a smaller budget, then
   dropped, so narration never talks over dialogue.
5. **Speech.** The browser's built-in voice speaks each cue as its gap starts and ducks the video
   to 35%, or the cue goes to your own screen reader. **Smart pause** handles talk-heavy videos
   (lectures, coding tutorials): when a slide or key step appears and no gap can say it in time,
   the video stops briefly at the end of the current caption line.
6. **Shared track cache.** Every cue is saved per video and mode; the next viewer of a described
   video gets it for **$0**.

Detail: [core pipeline](packages/core/src), [API](apps/api/README.md),
[extension](apps/extension/README.md), [web player](apps/web/README.md).

## Doing more with $10

The whole project runs on a $10 Meta API budget, including development, the showcase library and
the judges' live use. Measured, not estimated:

| What                               | Number                                                                                                                                                              |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One describe call (4 frames, warm) | **≈ $0.00033** ([spike](docs/spike-results.md))                                                                                                                     |
| Cost per minute of film            | **$0.0008–0.0013** ([showcase](docs/showcase.md)); NASA lessons $0.0001–0.0002                                                                                      |
| Prompt cache                       | 2,036 of 2,106 input tokens cached on a repeat call, cost $0.000386 → $0.000164 ([API](apps/api/README.md#live-smoke-test-one-paid-call--00004))                    |
| Showcase library                   | 26 videos, 164.6 min, 38 tracks, 1,549 cues, **0 over their word budget**, $0.868 in total (offline quality preset, [docs/showcase.md](docs/showcase.md))           |
| Total project spend                | **$0.39 of $10** (1,336 Ember calls, 287 minutes described) on Dec 1, 2026; live: [`/v1/budget`](https://between-the-lines-api.nhnihal100200.workers.dev/v1/budget) |

How:

- **`reasoning.effort: "minimal"`** (the API's default is the maximum). Reasoning tokens were the
  biggest cost line; `minimal` was as good as `low` in the spike, 30% cheaper and 0.7 s faster.
- **512 px frames = 211 tokens each**, and only scene changes are sent. Output tokens drive most of
  the cost, so output is capped at 700 tokens.
- **Cache-friendly prompts:** stable prefix first, one `prompt_cache_key` per mode, 24 h retention.
  A cache hit cuts cached input cost by 96%.
- **Free work stays local:** gap planning, word budgets and scene detection never call a model.
- **Described once, free after:** the shared track cache means a popular video is paid for once.
- **Hard limits in the API:** an atomic $9.00 global cap (402 when reached), a $0.05/day quota and
  30 calls/minute per install, and a worst-case reservation before every call that is settled to
  what Meta billed.

## Accessibility

- **Screen-reader output:** switch from the built-in voice to _My screen reader_ and every cue goes
  to an `aria-live` region for NVDA, JAWS or VoiceOver, with the video still ducked.
- **Ducking:** the video drops to 35% (adjustable) while a description is spoken and comes back to
  the exact volume you had.
- **Keyboard:** everything works without a mouse, with global shortcuts, a visible focus ring and a
  cue list that is one tab stop (arrow keys inside it).
- **Tested:** axe-core reports **0 violations** (WCAG 2.2 A/AA + best practices) on the live web
  demo, the gallery and player pages, and the extension side panel. `prefers-reduced-motion` is
  respected.

## Muse Ember only

Every model call in this project uses **`muse-ember-1.0`** through Meta's API
(`https://api.meta.ai/v1`), and `apps/api/src/ember.ts` is the only module that calls it. Speech is
the browser's built-in text-to-speech (`chrome.tts` / Web Speech API) or the user's own screen
reader, not a model. Scene detection, gap planning and word counting are plain code.

## Limitations

- **YouTube needs captions or a transcript.** Without dialogue timing there are no gaps to fit
  narration into.
- **Over-interpretation still happens occasionally.** Prompt `v4` fixed the invented creatures and
  paraphrased text we found, but runs vary; see the open issues in [showcase.md](docs/showcase.md).
  Timelapses can repeat themselves.
- **Live mode has little slack:** on a video nobody has described yet, descriptions arrive with a
  median lead time of about 2 s before their gap, so a slow call can make a cue late, and a late cue that no longer
  fits is skipped rather than talk over dialogue. Cached tracks have no wait.
- **Chrome only** (Edge also works); no Firefox or Safari build.
- Smart-pause texts are not cached, so later viewers of a cached track get no pauses.

## Tech stack

| Layer      | Choice                                                                                |
| ---------- | ------------------------------------------------------------------------------------- |
| Language   | TypeScript 5 (strict) everywhere, pnpm workspaces                                     |
| Shared     | `@btl/core`: gaps, word budgets, change detection, prompts, Zod schemas, WebVTT, cost |
| Model      | Muse Ember (`muse-ember-1.0`) via the `openai` SDK, Responses API, structured output  |
| API        | Hono on Cloudflare Workers, D1 (SQLite) + Drizzle, Workers Rate Limiting              |
| Extension  | WXT (Manifest V3), React 19, Tailwind CSS v4, Zustand, `chrome.tts`                   |
| Web player | Vite, React 19, Tailwind CSS v4 on Cloudflare Pages, Web Speech API                   |
| Batch      | Node + ffmpeg for the offline showcase tracks                                         |
| Quality    | Biome, Vitest, axe-core, GitHub Actions CI                                            |

## Repository layout

```text
apps/
  api/          Cloudflare Worker: /v1/describe, budget guard, track cache (README inside)
  extension/    Chrome extension: captions, keyframes, narration, side panel, smart pause
  web/          Web demo player and gallery
packages/
  core/         Pure TypeScript shared by everything, fully unit-tested
scripts/        Cost spike, offline batch describer, library builder, release packaging
docs/           Spike, batch and showcase results, release and submission notes
```

## Run it locally

Needs Node 22+ and pnpm. A Meta API key is needed only for the API and the scripts.

```powershell
pnpm install
Copy-Item .env.example .env                               # MODEL_API_KEY for scripts/
Copy-Item apps/api/.dev.vars.example apps/api/.dev.vars   # MODEL_API_KEY for wrangler dev
pnpm --filter @btl/api db:migrate:local
pnpm --filter @btl/api dev                                # API on http://127.0.0.1:8787
pnpm --filter @btl/web dev                                # web player on http://localhost:5173
pnpm --filter @btl/extension dev                          # Chrome with the extension loaded
```

The web player and extension use the deployed API by default; point them at `wrangler dev` with
`VITE_API_URL` and `WXT_BTL_API_URL`. Checks: `pnpm lint`, `pnpm typecheck`, `pnpm test`,
`pnpm build`. Release zip: `pnpm extension:release` ([docs/release.md](docs/release.md)).

## Credits and licenses

The showcase videos are openly licensed; tracks were written from the files on archive.org, never
from YouTube.

- _Tears of Steel_ © Blender Foundation | mango.blender.org,
  [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)
- _Sintel_ © Blender Foundation | durian.blender.org,
  [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)
- _Cosmos Laundromat_ © Blender Foundation | gooseberry.blender.org,
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- _Big Buck Bunny_ © 2008 Blender Foundation | www.bigbuckbunny.org,
  [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)
- _Spring_ © Blender Animation Studio | cloud.blender.org/spring,
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- _Caminandes: Llama Drama_ and _Caminandes: Gran Dillama_ © 2013 Blender Foundation |
  caminandes.com, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)
- _Biomining in Space_, courtesy NASA Johnson Space Center; _Real World: Calculating Shuttle Launch
  Windows_, _Launchpad: Phase Diagrams and Why You Cannot Make a Snowball on Mars_ and _Real World:
  Keeping the International Space Station in Orbit_, courtesy NASA eClips; _Timelapse: Space
  Shuttle Discovery Arrives at the Mate/Demate Device_ and _Time Lapse: Mobile Launcher Moves_,
  courtesy NASA Kennedy Space Center. Public domain
  ([NASA media guidelines](https://www.nasa.gov/nasa-brand-center/images-and-media/)).
- _Coffee Run_ and _Wing It!_ © Blender Foundation | studio.blender.org,
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- _Steamboat Willie_ (1928) and _The Skeleton Dance_ (1929), Walt Disney & Ub Iwerks; _One Week_
  (1920), Buster Keaton & Eddie Cline; _Feline Follies_ (1919), Pat Sullivan / Otto Messmer; _The
  Immigrant_ (1917), Charlie Chaplin. Public domain in the US; source archive.org.
- [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) on YouTube: "Interface Overview –
  Blender 2.80 Fundamentals" © Blender Foundation; "Afternoon Class" by Seoro Oh (Osro); "Koji" by
  Ammonite & Zean; "Best Marinara Sauce Ever! – No Talk Recipe" by Connie's RAWsome Kitchen; "How
  To Make an Origami Mouse" by Simple Folding.
- Perseverance entry, descent and landing animation, NASA/JPL-Caltech (public domain).

Between the Lines is licensed under the [Apache License 2.0](LICENSE).
