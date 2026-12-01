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
> video through a Chrome extension, and in a no-install web player with 13 openly licensed films
> and NASA lessons. Narration goes to the browser's voice with ducking or to your own screen
> reader, and a video described once is free for everyone after.

## Long description

> **The problem.** Audio description (AD) narrates the visual parts of a video for people who
> can't see them. Done professionally it costs about $15 per minute of video, so it exists for a
> few films and almost nothing on YouTube.
>
> **What we built.** Between the Lines writes AD with Muse Ember and fits it into the silences
> between lines of dialogue, so it never talks over the people on screen. It has three parts: a
> Chrome extension that describes any YouTube video with captions while you watch, a web player
> and gallery of 13 openly licensed videos with finished tracks (no install), and a small API on
> Cloudflare Workers that holds the key, enforces the budget and caches every track.
>
> **How it works.** Captions give the dialogue timing, so every gap gets a word budget (2.5 words
> per second). A cheap thumbnail diff picks scene changes, and only those keyframes are sent, as
> 512 px JPEGs. One Muse Ember call describes up to four gaps at once, with a cached style guide
> and few-shot examples, a registry of who is who, and structured output. Cues that run long are
> retried once with a smaller budget, then dropped. The extension speaks each cue as its gap
> starts and ducks the video, or hands it to NVDA, JAWS or VoiceOver. For talk-heavy videos with
> no gaps, smart pause stops the video at the end of a line when a slide or key step appears.
>
> **Doing more with $10.** The whole project, development included, runs on a $10 Meta API
> budget. We measured before building: `reasoning.effort: "minimal"` (the default is the
> maximum), 512 px frames at 211 tokens each, a cache-friendly prompt prefix (2,036 of 2,106
> input tokens cached on a repeat call) and output capped at 700 tokens. A describe call costs
> about $0.00033 and a minute of film $0.0008–0.0013. The showcase library (13 videos, 18
> tracks, 517 cues, zero over their word budget) cost $0.11. The API has an atomic $9 hard cap,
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
open the web demo and the YouTube tabs, and play each clip once so the shared tracks are cached
(no waiting on camera).

| Time | Show                                                                                                                      | Say                                                                                                                                                          |
| ---- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0:00 | Landing page of the web demo, the $15 vs $0.001 line                                                                      | "Professional audio description costs about fifteen dollars a minute, so almost no online video has it. Between the Lines does it for a tenth of a cent."    |
| 0:15 | Web player, _Tears of Steel_ from about 0:50 with the transcript open; two or three descriptions spoken between lines     | "Muse Ember writes what's on screen, and we speak it only in the gaps between lines of dialogue. Every cue fits its gap's word budget, and the video ducks." |
| 0:40 | Gallery page, then one dialogue-free film (_Big Buck Bunny_ or _Spring_)                                                  | "Thirteen openly licensed films and NASA lessons, eighteen finished tracks, for eleven cents in total."                                                      |
| 0:55 | YouTube, _Tears of Steel_ (`R6MlUcmOul8`) with the side panel: status, cues marked _Spoken_, the cost meter               | "The Chrome extension does the same on any captioned YouTube video, live. This one was described once; now it's cached and free for everyone."               |
| 1:10 | A talk-heavy video (Fireship's _Rust in 100 Seconds_, `5C_HPTJg5ek`, smart pause on **learning**) pausing on a code slide | "When there's no gap, like in a coding tutorial, smart pause stops the video at the end of a line to read the code, then plays on."                          |
| 1:25 | Settings: switch output to **My screen reader**, NVDA (or Narrator) reading the next cue; press Alt+Shift+L to repeat     | "It works with your own screen reader and entirely from the keyboard."                                                                                       |
| 1:40 | README "Doing more with $10" table or `/v1/budget`                                                                        | "Minimal reasoning, small frames and a cached prompt: about three hundredths of a cent per call. The whole project has spent under a dollar of its ten."     |
| 1:52 | Logo                                                                                                                      | "Described once, free forever after. Between the Lines."                                                                                                     |

Adjust the "under a dollar" line if `/v1/budget` says otherwise. Don't claim benchmark results:
the benchmark was postponed.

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
