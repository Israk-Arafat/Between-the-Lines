# Submission kit

Ready-to-paste text for the Meta Muse Ember hackathon form (due **Wed Dec 2, 9 PM ET**), the
2-minute demo video script, and a checklist. Numbers are the measured ones from the
[README](../README.md); before pasting, refresh the spend line from
[`/v1/budget`](https://between-the-lines-api.nhnihal100200.workers.dev/v1/budget) (`spentUsd`,
`calls`).

## Links

| What                  | URL                                                               |
| --------------------- | ----------------------------------------------------------------- |
| Repository            | https://github.com/Israk-Arafat/Between-the-Lines                 |
| Web demo (no install) | https://between-the-lines-app.pages.dev                           |
| Gallery               | https://between-the-lines-app.pages.dev/gallery                   |
| Extension zip         | https://github.com/Israk-Arafat/Between-the-Lines/releases/latest |
| Live budget           | https://between-the-lines-api.nhnihal100200.workers.dev/v1/budget |

## Short description (one paragraph)

> **Between the Lines: audio description, between the lines.** Professional audio description for
> blind and low-vision viewers costs about $15 a minute, so almost no online video has it. Between
> the Lines uses Muse Ember to write descriptions of what's on screen and speaks them only in the
> pauses between lines of dialogue, for about $0.001 a minute. It runs on any captioned YouTube
> video through a Chrome extension, and in a no-install web player with 26 openly licensed films,
> silent classics, how-tos and NASA videos. Narration goes to the browser's voice with ducking or to your own screen
> reader, and a video described once is free for everyone after.

## Long description

> **The problem.** Audio description (AD) narrates the visual parts of a video for people who
> can't see them. Done professionally it costs about $15 per minute of video, so it exists for a
> few films and almost nothing on YouTube.
>
> **What we built.** Between the Lines writes AD with Muse Ember and fits it into the silences
> between lines of dialogue, so it never talks over the people on screen. It has three parts: a
> Chrome extension that describes any YouTube video with captions while you watch, a web player
> and gallery of 26 openly licensed videos with finished tracks (no install), and a small API on
> Cloudflare Workers that holds the key, enforces the budget and caches every track. The gallery
> leads with what description is for: _Steamboat Willie_, Buster Keaton's _One Week_ (title
> cards read aloud), the wordless _Coffee Run_, and a Blender tutorial where the player pauses
> for a description when the host never stops talking.
>
> **How it works.** Captions give the dialogue timing, so every gap gets a word budget (2.5 words
> per second). A cheap thumbnail diff picks scene changes, and only those keyframes are sent, as
> 512 px JPEGs. One Muse Ember call describes up to four gaps at once, with a cached style guide
> and few-shot examples, a registry of who is who, and structured output. Cues that run long are
> retried once with a smaller budget, then dropped. The extension speaks each cue as its gap
> starts and ducks the video, or hands it to NVDA, JAWS or VoiceOver. For talk-heavy videos with
> no gaps, smart pause (extension) and extended description (web player) stop the video at the end
> of a sentence when a slide or key step appears, say it, and play on. Videos where the narrator
> already says everything get only a few descriptions, by design.
>
> **Doing more with $10.** The whole project, development included, runs on a $10 Meta API
> budget. We measured before building: `reasoning.effort: "minimal"` (the default is the
> maximum), 512 px frames at 211 tokens each, a cache-friendly prompt prefix (2,036 of 2,106
> input tokens cached on a repeat call) and output capped at 700 tokens. A live describe call costs
> about $0.00033 and a minute of film $0.0008–0.0013. The showcase library uses a slower,
> more careful offline preset: 26 videos, 38 tracks, 1,549 cues, zero over their word budget,
> for $0.87 ($0.005 a minute). The API has an atomic $9 hard cap,
> a per-install daily quota and a rate limit, and the shared track cache makes every later viewer
> free. Total spend so far: **$X.XX of $10** (from `/v1/budget`).
>
> **Accessibility.** Screen-reader output through a live region, keyboard shortcuts for
> everything, a keyboard-operable side panel and player, and 0 axe-core violations (WCAG 2.2
> AA) on the web demo and the side panel.
>
> **Muse Ember only.** Every model call uses `muse-ember-1.0`. Speech is the browser's built-in
> text-to-speech or the user's screen reader, not a model; scene detection and gap planning are
> plain code.
>
> **Limits.** YouTube videos need captions or a transcript; descriptions can occasionally
> over-interpret an unclear shot; live descriptions arrive with a median lead of about 2 s; Chrome
> (and Edge) only.

## Demo video script (2 minutes)

Record at 1080p with system audio. Before recording: install the release zip, pin the **B** icon,
open the web demo, the gallery and the YouTube tabs, and play each clip once so the shared tracks
are cached (no waiting on camera). Order: a film with no dialogue first (description carries the
whole story), then a "watch me do it" tutorial (extended description and smart pause), then a film
with dialogue (description fits between the lines), and say plainly that talk-heavy videos need
little description.

| Time                                                                                               | Show                                                                                                                                                                                                                 | Say                                                                                                                                                         |
| -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0:00                                                                                               | Gallery, "Best demos" row. Open _Steamboat Willie_ (opens in cinematic) and play from 0:15 with description **off** for 5 s, then press **D**: "Mickey leans on the ship's wheel…", "Pete pulls Mickey's ears long…" | "Without sight, Steamboat Willie is just a tune. Every joke is visual. Between the Lines describes it, in the gaps."                                        |
| 0:25                                                                                               | _One Week_, 2:05–2:45: the title card is read aloud ("I've had a lovely afternoon on your merry-go-round"), then the Friday 13 calendar                                                                              | "Silent films tell their story in title cards. Muse Ember reads them word for word."                                                                        |
| 0:40                                                                                               | _Interface Overview: Blender 2.80 Fundamentals_ (learning), from 1:20: the host keeps talking, the video **pauses** to say "The viewport splits horizontally into two…" and plays on                                 | "In a tutorial, 'click here' means nothing if you can't see here. When the host never stops talking, the player pauses, says what changed, and carries on." |
| 0:58                                                                                               | Optional: YouTube, Fireship's _Rust in 100 Seconds_ (`5C_HPTJg5ek`) with the side panel, smart pause on **learning**, pausing on a code slide                                                                        | "The Chrome extension does the same live on YouTube: smart pause reads the code on screen."                                                                 |
| 1:10                                                                                               | Homepage sample: _Tears of Steel_ 0:50–1:17, dialogue and descriptions taking turns in the transcript under the video                                                                                                | "With dialogue, captions tell us where people pause, so descriptions fit between the lines and never talk over anyone."                                     |
| 1:25                                                                                               | Gallery, "Talk-heavy lessons" shelf: a NASA lesson with 2–4 descriptions                                                                                                                                             | "And when a narrator already says what's on screen, we add almost nothing. Talk-heavy videos need little description, and that's by design."                |
| 1:35                                                                                               | Settings: **My screen reader**, NVDA (or Narrator) reading the next cue; press Alt+Shift+R to repeat                                                                                                                 | "It works with your own screen reader and entirely from the keyboard."                                                                                      |
| 1:45                                                                                               | `/v1/budget` or the README "Doing more with $10" table                                                                                                                                                               | "Twenty-six videos, nearly three hours, under a dollar of Muse Ember. The whole project has spent under two dollars of its ten."                            |
| 1:55                                                                                               | Logo                                                                                                                                                                                                                 | "Described once, free forever after. Between the Lines."                                                                                                    |
| Adjust the "under two dollars" line if `/v1/budget` says otherwise. Don't claim benchmark results: |
| the benchmark was postponed.                                                                       |

## Checklist

- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` pass on `main`.
- [ ] Push `main` and check that CI is green on GitHub.
- [ ] `pnpm extension:release`, then publish the release with the `gh release create` command in
      [release.md](release.md); download the zip from the release page and load it unpacked once.
- [ ] Open the web demo and the gallery in a private window; play _Tears of Steel_ with sound.
- [ ] Record and upload the demo video (YouTube unlisted or similar); add its link to the README's
      "Try it" section and to the form.
- [ ] Refresh the spend figure from `/v1/budget` in the long description (and the README if it
      changed much).
- [ ] Make sure the repository is public, then paste the short and long descriptions and the links
      above into the submission form before **Wed Dec 2, 9 PM ET**.
