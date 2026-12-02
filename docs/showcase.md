# Showcase library

Twenty-six openly licensed videos with finished audio-description tracks, written offline by
`scripts/batch.ts` with the same `@btl/core` pipeline the extension uses live and served by the
deployed API. The first thirteen were run on Tue Dec 1, 2026, first with prompt `v3` (T12a) and then with prompt `v4`
(T12e, [stricter about what is visible](#prompt-v4-describe-only-what-is-clearly-visible)), and
re-run on Wed Dec 2 with prompt `v9` and the batch's quality preset, which fixed cues that
described things seconds before they appeared
([timing and accuracy](#timing-and-accuracy-the-quality-preset-and-prompts-v5v9)). Thirteen more
were added on Dec 2 for a stronger demo: silent films, wordless animation and "watch me do it"
how-tos, where the meaning is visual and nothing is spoken
([demo videos](#demo-videos-added-dec-2)). All served tracks are `v9`. The gallery's
machine-readable manifest is [`apps/web/public/library.json`](../apps/web/public/library.json).

## The library

| Video                                                     | Category                          | Length | Licence       | Mode      | Cues | Narrated | Cost     |
| --------------------------------------------------------- | --------------------------------- | ------ | ------------- | --------- | ---- | -------- | -------- |
| _Tears of Steel_                                          | Live-action sci-fi                | 12:14  | CC BY 3.0     | essential | 76   | 32%      | $0.05162 |
| _Sintel_                                                  | Animated fantasy                  | 14:48  | CC BY 3.0     | essential | 103  | 38%      | $0.05935 |
|                                                           |                                   |        |               | cinematic | 116  | 45%      | $0.06279 |
| _Cosmos Laundromat: First Cycle_                          | Animated drama                    | 12:10  | CC BY 4.0     | essential | 60   | 26%      | $0.04343 |
| _Big Buck Bunny_                                          | Animated comedy, no dialogue      | 9:56   | CC BY 3.0     | essential | 79   | 45%      | $0.04314 |
|                                                           |                                   |        |               | cinematic | 86   | 50%      | $0.04407 |
| _Spring_                                                  | Animated fantasy, no dialogue     | 7:44   | CC BY 4.0     | essential | 66   | 49%      | $0.03563 |
|                                                           |                                   |        |               | cinematic | 71   | 57%      | $0.03796 |
| _Caminandes 1: Llama Drama_                               | Animated short, no dialogue       | 1:30   | CC BY 3.0     | essential | 10   | 40%      | $0.00496 |
| _Caminandes 2: Gran Dillama_                              | Animated short, no dialogue       | 2:26   | CC BY 3.0     | essential | 18   | 44%      | $0.01080 |
| _Biomining in Space_                                      | Science explainer (NASA)          | 1:36   | Public domain | essential | 2    | 5%       | $0.00159 |
| _Real World: Calculating Shuttle Launch Windows_          | Math lesson (NASA eClips)         | 6:48   | Public domain | essential | 2    | 1%       | $0.00190 |
|                                                           |                                   |        |               | learning  | 4    | 2%       | $0.00257 |
| _Launchpad: Phase Diagrams … Snowball on Mars_            | Science lesson (NASA eClips)      | 7:18   | Public domain | essential | 4    | 3%       | $0.00344 |
|                                                           |                                   |        |               | learning  | 6    | 4%       | $0.00386 |
| _Real World: Keeping the ISS in Orbit_                    | Math lesson (NASA eClips)         | 5:38   | Public domain | essential | 3    | 3%       | $0.00328 |
| _Timelapse: Space Shuttle Discovery … Mate/Demate Device_ | Space footage (NASA), no dialogue | 2:08   | Public domain | essential | 13   | 35%      | $0.00861 |
| _Time Lapse: Mobile Launcher Moves_                       | Space footage (NASA), no dialogue | 4:18   | Public domain | essential | 21   | 32%      | $0.01683 |
| _Steamboat Willie_ ★                                      | Animated cartoon (1928)           | 7:46   | Public domain | essential | 51   | 43%      | $0.02713 |
|                                                           |                                   |        |               | cinematic | 52   | 47%      | $0.02719 |
| _Coffee Run_ ★                                            | Animated short, no dialogue       | 3:04   | CC BY 4.0     | essential | 28   | 52%      | $0.01625 |
|                                                           |                                   |        |               | cinematic | 30   | 56%      | $0.01954 |
| _One Week: The Storm and the Train_ ★ (15:00–22:16)       | Silent comedy (1920)              | 7:16   | Public domain | essential | 61   | 48%      | $0.02640 |
|                                                           |                                   |        |               | cinematic | 64   | 52%      | $0.02589 |
| _Interface Overview: Blender 2.80 Fundamentals_ ★         | Software tutorial                 | 11:12  | CC BY 3.0     | essential | 21   | 9%       | $0.00884 |
|                                                           |                                   |        |               | learning  | 25   | 12%      | $0.00908 |
| _Afternoon Class_                                         | Animated short, no dialogue       | 3:50   | CC BY 3.0     | essential | 34   | 51%      | $0.01780 |
|                                                           |                                   |        |               | cinematic | 36   | 55%      | $0.01673 |
| _The Skeleton Dance_                                      | Animated cartoon (1929)           | 5:31   | Public domain | essential | 39   | 41%      | $0.02439 |
| _Wing It!_                                                | Animated comedy, no dialogue      | 3:57   | CC BY 4.0     | essential | 32   | 44%      | $0.02173 |
| _Koji_                                                    | Animated action, no dialogue      | 4:50   | CC BY 3.0     | essential | 39   | 47%      | $0.02253 |
| _Felix the Cat: Feline Follies_ (0:00–4:01)               | Silent cartoon (1919)             | 4:01   | Public domain | essential | 28   | 43%      | $0.01092 |
| _The Immigrant: The Crossing_ (0:00–8:25)                 | Silent comedy (1917)              | 8:25   | Public domain | essential | 68   | 49%      | $0.03987 |
| _Best Marinara Sauce Ever! No-Talk Recipe_                | Cooking how-to, no dialogue       | 5:19   | CC BY 3.0     | essential | 30   | 30%      | $0.02256 |
|                                                           |                                   |        |               | learning  | 42   | 45%      | $0.02264 |
| _How To Make an Origami Mouse_                            | Craft how-to, no dialogue         | 7:32   | CC BY 3.0     | essential | 53   | 45%      | $0.02948 |
|                                                           |                                   |        |               | learning  | 59   | 49%      | $0.02970 |
| _Perseverance Rover's Descent and Touchdown on Mars_      | Space animation (NASA/JPL)        | 3:10   | Public domain | essential | 17   | 28%      | $0.01323 |

**Totals (`v9`, quality preset):** 26 videos, 164.6 minutes, 38 tracks, 1,549 cues, **zero cues
over their word budget**, zero failed calls in the published runs, $0.8677 ($0.0053/min). ★ marks
the gallery's "Best demos" row. "Narrated" is the share of the running time the cues take to speak
at 2.5 words per second; the wordless films sit at 41–56% (the quality preset caps a window at
70%), the Blender tutorial at 9–12% because the host talks almost throughout. The first thirteen
videos (18 tracks, 740 cues, $0.4358) were run first; the Dec 2 additions are 20 tracks, 809
cues, $0.4319. All 38 tracks are `complete` (pipeline `v9`) on the deployed API. The `v4` library
(standard preset) had 517 cues for $0.1142; see
[timing and accuracy](#timing-and-accuracy-the-quality-preset-and-prompts-v5v9) for why the
library moved to the quality preset.

Credits, as the gallery must show them (also in `library.json`):

- _Tears of Steel_ © Blender Foundation | mango.blender.org (CC BY 3.0)
- _Sintel_ © Blender Foundation | durian.blender.org (CC BY 3.0)
- _Cosmos Laundromat_ © Blender Foundation | gooseberry.blender.org (CC BY 4.0)
- _Big Buck Bunny_ © 2008 Blender Foundation | www.bigbuckbunny.org (CC BY 3.0)
- _Spring_ © Blender Animation Studio | cloud.blender.org/spring (CC BY 4.0)
- _Caminandes: Llama Drama_ and _Caminandes: Gran Dillama_ © 2013 Blender Foundation |
  caminandes.com (CC BY 3.0)
- NASA videos: courtesy NASA Johnson Space Center, NASA eClips and NASA Kennedy Space Center. NASA
  material is not copyrighted in the US ([NASA media usage guidelines](https://www.nasa.gov/nasa-brand-center/images-and-media/)).
- _Coffee Run_ and _Wing It!_ © Blender Foundation | studio.blender.org (CC BY 4.0)
- _Steamboat Willie_ (1928) and _The Skeleton Dance_ (1929), Walt Disney & Ub Iwerks; _One Week_
  (1920), Buster Keaton & Eddie Cline; _Feline Follies_ (1919), Pat Sullivan / Otto Messmer; _The
  Immigrant_ (1917), Charlie Chaplin. Public domain in the US; source archive.org.
- YouTube, CC BY: "Interface Overview – Blender 2.80 Fundamentals" © Blender Foundation;
  "Afternoon Class" by Seoro Oh (Osro); "Koji" by Ammonite & Zean; "Best Marinara Sauce Ever! – No
  Talk Recipe" by Connie's RAWsome Kitchen; "How To Make an Origami Mouse" by Simple Folding.
- Perseverance landing animation: NASA/JPL-Caltech.

Videos stream from archive.org and NASA (all H.264/AAC MP4), or from our Cloudflare R2 bucket for
the YouTube CC BY downloads and the public-domain clips cut with ffmpeg ([hosting](hosting.md)).
Subtitles come from archive.org, durian.blender.org or R2. Not included: _Elephants Dream_ (only
coarse auto-captions were found, so gaps would be wrong), _Sprite Fright_ (no English subtitles),
_Agent 327_ and _Charge_ (licensing unclear or no-derivatives). YouTube is never streamed.

## Spend

| Run                                                                                                                | Cost                                                                     |
| ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| `--dry-run`, whole library, essential                                                                              | free (est. $0.07769 for all 13, incl. the already-done _Tears of Steel_) |
| 12 new essential tracks                                                                                            | $0.05697                                                                 |
| 3 cinematic + 2 learning tracks                                                                                    | $0.04086                                                                 |
| **T12a total** (`/v1/budget` $0.06586 → $0.16370)                                                                  | **$0.09784**                                                             |
| T12e A/B runs through local `wrangler dev`                                                                         | $0.01542 (not on the deployed ledger)                                    |
| T12e first `v4` pass, all 18 tracks (discarded)                                                                    | $0.11227                                                                 |
| T12e final `v4` pass, all 18 tracks                                                                                | $0.11525                                                                 |
| **T12e total** (`/v1/budget` $0.16370 → $0.39122)                                                                  | **$0.24294** incl. the local A/B runs                                    |
| Dec 2 `v5`–`v8` A/B runs (_Big Buck Bunny_ ×5, _Spring_), deployed API, plus a discarded partial `v8` library pass | $0.44                                                                    |
| Dec 2 A/B runs through local `wrangler dev` (`v6` medium, `v9` first 3:30 of two films)                            | $0.07699 (not on the deployed ledger)                                    |
| Dec 2 final `v9` pass, all 18 tracks, quality preset                                                               | $0.43583                                                                 |
| **Dec 2 total** (`/v1/budget` $0.39444 → $1.27258)                                                                 | **$0.95513** incl. the local A/B runs                                    |
| Dec 2 demo videos: 13 new videos, 20 published tracks                                                              | $0.43190                                                                 |
| Dec 2 demo videos: discarded runs (_Steamboat Willie_ before its cast, _Marinara_ essential twice)                 | $0.10548                                                                 |
| **Demo videos total** (`/v1/budget` $1.27258 → $1.80996)                                                           | **$0.53738**                                                             |

The `v3` _Tears of Steel_ track was the run from T11b ($0.01300); `v4` re-ran it with the rest.
Films cost $0.0008–0.0013 per minute; the NASA lessons cost $0.0001–0.0002 per minute because their
narration leaves almost no gaps. The dry-run estimate never came in under an essential run: films
were within 20%, while short videos were overestimated by up to 45% (the estimator assumes a cold
cache on the first call). Cinematic tracks cost 13–15% more than essential. `v4`'s longer prefix (about 690 more input tokens per call on _Tears of Steel_, 3,776 → 4,465,
mostly served from the prefix cache) made the library 3% dearer ($0.1142 vs $0.1108).

## Videos without dialogue

With no subtitles, `planGaps` sees the whole video as one silence. `splitLongGaps`
(`scripts/lib/plan.ts`) splits every long silence into narration windows that start just before a
shot cut from the change detector (the cut nearest ¾ of the way into the window), or evenly when a
shot has no cut. The `quality` preset (the default since `v5`) uses **3.5–8 s windows that may
talk for 70% of their time, at most 15 words** (8 s → 13 words, 6 s → 9); the `standard` preset
keeps `v4`'s 6–12 s windows at 60%. Windows whose keyframes add nothing new are skipped, and the
model may also stay silent. Unit tests: `scripts/test/plan.test.ts`.

## Timing and accuracy: the quality preset and prompts `v5`–`v9`

**The timing bug.** The `v4` _Big Buck Bunny_ track described things seconds before they
happened ("A large rabbit sleeps curled inside a grassy burrow, then stirs awake." is spoken at
0:35, but he stirs around 0:40). Checked with evidence, not guesses:

- **Not the video.** The streamed archive.org file is the file the batch used: same duration
  (9:56.50), codec and bitrate, and ffmpeg frame MD5s at 1:00, 5:00 and 9:10 are identical.
- **Not the player.** `CueScheduler` fires a cue on the first 100 ms tick after its start, and
  the cue start is the window start; speech starts within a few hundred milliseconds.
- **The pipeline.** Each 8–12 s window was narrated from its start but given keyframes from
  across the whole window, and `selectKeyframesForGap` breaks ties towards the _latest_ frames.
  Re-planning the `v4` run showed every cue's frames against its speech: **the last frame came a
  median 3.0 s after the cue finished speaking, more than 2 s after for 72% of cues, up to 6.8 s.**

**The fix (quality preset, `batch --preset quality`, the default).** Shorter 3.5–8 s windows;
frames are **sampled every 1.5 s across each cue's speaking span** (window start + its word budget
at 2.5 words/s + 1 s) instead of across the window, plus up to two detected keyframes from just
before the window as lead-up; the prompt (`v5`) labels every keyframe with its gap and offset
("Keyframe 3 at 35.18s, in gap g34930, 0.25s after it starts") and says a cue must describe what
is on screen while it is spoken, never later frames. Result on _Big Buck Bunny_: the last frame
comes a **median 1.4 s after the cue's speech (over 2 s for 9% of cues, max 3.0 s)**; those late
frames are only ones a shorter-than-budget cue does not use.

**Accuracy.** The preset also sends 768 px frames (512 px live), shows the model all five recent
cues, and asks for `reasoning.effort: "medium"` (live stays `minimal`; the API accepts an
`effort` field). Prompt changes, each A/B tested on _Big Buck Bunny_ and committed separately:

| Version | Change                                                                                                   | What the A/B showed on _Big Buck Bunny_                                                                                   |
| ------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `v5`    | Keyframes tied to gaps; never narrate ahead; species only from clear features                            | Timing fixed, but the squirrels became "the brown / red / grey animal"                                                    |
| `v6`    | Name an animal's kind when its shape makes it clear                                                      | `low` effort: the dim first frame made the rabbit "the large animal" for the whole film; `medium`: "the rabbit" from 0:46 |
| `v7`    | Labels without a kind are temporary; name kinds (squirrel, chinchilla); `medium` effort in the preset    | Squirrel named, but the rabbit drifted "brown rabbit" → "the grey animal" (the chinchilla's label) → "large white rabbit" |
| `v8`    | A label that names the kind is final, colour included; match characters by kind first                    | Stable labels, but _Spring_'s girl stayed "the lone figure" all film (she first appears tiny on a ridge)                  |
| `v9`    | A few-shot per mode shows a vague registry label ("a lone figure") replaced once a close frame shows her | _Spring_: "The girl in red offers food." by 0:52; _Big Buck Bunny_: "the large rabbit", "the brown squirrel"              |

Before (`v4`, standard preset) and after (`v9`, quality preset, the published track), checked
against the frames:

| _Big Buck Bunny_ | `v4`                                                                                                 | `v9`                                                                                                                                                                                      |
| ---------------- | ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0:31–0:47        | 0:35 "A large rabbit sleeps curled inside a grassy burrow, then stirs awake." (he stirs ~5 s later)  | 0:31 "Closer to the hole, a large dark shape sleeps curled inside." 0:39 "The large bunny wakes and opens his eyes." 0:47 "The large bunny emerges from the hole and stretches, yawning." |
| 0:15–0:23        | 0:23 "Text: THE PEACH OPEN MOVIE PROJECT PRESENTS. Title: Big Buck Bunny." (first card already gone) | 0:16 "A bird flies off. Text: The Peach Open Movie Project Presents." 0:23 "A tree with a dark hole. Text: Big Buck Bunny."                                                               |
| 0:56             | "The large rabbit stands over the camera, looking down." (camera language)                           | 0:55 "Large bunny tilts head up, eyes closed."                                                                                                                                            |
| 2:07–2:29        | 2:29 "A fox and a dark animal join the squirrel." (there is no fox)                                  | 2:07 "The pink butterfly leaves; a brown animal appears on the tree."                                                                                                                     |
| 3:06–3:18        | 3:14 "The squirrel smashes the purple butterfly with a stone." (frames up to 6 s later)              | 3:06 "Brown animal aims a stone at the pink butterfly." 3:12 "The brown animal raises the stone; bunny gasps." 3:17 "Bunny recoils as brown animal grabs pink butterfly."                 |

Timing on _Big Buck Bunny_ after `v9`: the last frame comes a median 1.4 s after the cue's
speech, over 2 s for 9% of cues, at most 3.0 s. Still imperfect: runs vary (the `v9` run calls the
flying squirrel "the brown animal", where the `v8` run said "the squirrel"), and at 6:21 it calls
the climbing squirrel "the reddish animal". The quality preset costs **$0.0043 per minute** on
_Big Buck Bunny_ ($0.0431 for the film), about 4× `v4`'s $0.0011/min, and is still about four
cents per ten-minute film.
Review sheets: `pnpm --filter @btl/scripts review [film|all] [--mode M] [--out DIR]` writes one
self-contained HTML page per track: every window, its cue, the frames the model saw as thumbnails
(green: on screen while the cue is spoken, grey: lead-up, red: more than 1 s after the cue ends),
the previous track's cue (`--before`, default `media/v4`), and highlights on risky words, names and
on-screen text.

## Demo videos (added Dec 2)

The first library was talk-heavy: the NASA lessons got 2–4 cues each because the narrator already
says what is on screen. Audio description earns its keep where **the meaning is visual and nothing
is spoken**, so the shortlist in [demo-candidates.md](demo-candidates.md) was added: silent-film
gags and title cards, wordless animation, and "watch me do it" how-tos.

- **Clips.** _One Week_ (22:17), _The Immigrant_ (20:00) and _Feline Follies_ (whose original
  ending is bleak) were trimmed with ffmpeg to the excerpts in the table, and _Steamboat Willie_
  (7:47, under the 8-minute mark, so kept whole) was re-encoded from 1080p to 720p. The clips are
  the files the batch described and the player streams, from R2, so cue times match without any
  start offset in the player. See [hosting](hosting.md).
- **Title cards** are read verbatim: _One Week_ "Text: I've had a lovely afternoon on your
  merry-go-round.", "A calendar reads: To-day is Friday 13, then Saturday 14.", "Text: You're on
  the wrong lot."; _Feline Follies_ "Text: Pussyville has its "Follies" as well as Broadway.";
  _The Immigrant_ "The arrival in the Land of Liberty.", then "The Statue of Liberty appears
  against the sky." Long cards are read from their opening words to a natural break (rule 4).
- **How-tos in learning mode** read every on-screen step: _Marinara_ "Text: 5 LARGE CLOVES
  GARLIC CRUSHED." then "Garlic is pressed into the onions."; the Blender tutorial reads the
  shortcut overlay, "Text: Shift + A. A second cube appears in the foreground."
- **Extended description for a talking tutorial.** The Blender host talks almost without pause
  (one silence of 1.5 s or more in 11 minutes), so a normal track gets one cue. Films with
  `extendedDescription` (or `batch --extended`) get extra windows from `extendedGaps`
  (`scripts/lib/plan.ts`): at the end of a spoken sentence where the picture changed since the
  last window, at most one per 15 s, each with a 12-word budget whatever its length (27 windows
  in 11 minutes). The web player pauses the video while a cue that needs clearly longer than its
  window is spoken and resumes when it ends (WCAG 1.2.7, extended audio description; setting
  "Pause the video when a description needs more time", on by default). Ordinary tracks never
  trigger it: their cues fit their gaps by construction.
- **Cast list.** _Steamboat Willie_'s first run said "the mouse captain" and "the tall dark
  animal". A film's `cast` (visual label → name, only for names a title card gives) now seeds the
  registry, which prompt rule 8 already lets the model take names from; no prompt change. The
  rerun says "Mickey steers the boat", "Pete pulls Mickey's ears long", "Minnie points".
- **Default mode.** `defaultMode` in `films.ts` (carried into `library.json`) opens _Steamboat
  Willie_ in cinematic, and the tutorial and how-tos in learning.
- **Gallery.** A "Best demos" row (`featured` rank: _Steamboat Willie_, _Coffee Run_, _One Week_,
  the Blender tutorial) leads; videos with dialogue and under one cue per minute (the three NASA
  lessons) move to a last "Talk-heavy lessons" shelf that says why they need few descriptions.

**Review.** Review sheets for every new track (`review <id> --out …`) plus contact sheets of the
frame one second into each cue were checked for the three hero films:

- _Coffee Run_: every cue matches its frame (rooftops, hospital, Ferris wheel, wedding, rainy
  graveyard, stroller, the proposal) and is on time. One slip: "teal-haired" becomes
  "blue-haired" in the last cue.
- _One Week_: cards verbatim and the finale right ("Train approaches behind the house", "The
  train passes behind the tilted house", "The train smashes into the house"). Buster starts as
  "the umbrella man" (a guest's label), then becomes "the young man".
- _Steamboat Willie_: the published cinematic track is right on the cow and crane, the
  KITCHEN door, the cat swung by its tail, the potato bin and THE END. **Still wrong:** the goat
  eating the guitar and sheet music reads as "the goat mouths the guitar", Minnie cranking the
  goat's tail like a phonograph is missed, and the duck Mickey squeezes at 5:24 is called "the
  cat". The essential track (with the cast) is worse there: it gives the cat and the duck
  Minnie's label, which is why the player opens this film in cinematic. A prompt change would
  not reliably fix a misread gag, so none was made.

Live check on the deployed site (headless Edge, real speech): 20 sampled cues on the four hero
pages were spoken within 0.08 s of their start; on the Blender tutorial the video paused for each
of 5 extended cues and resumed after it; R2 and archive.org videos seek to 80% and keep playing.

## How to run

```powershell
pnpm --filter @btl/scripts fetch-media all                       # ~1.3 GB into media/ (gitignored)
pnpm --filter @btl/scripts batch all --dry-run --api             # per-video plan + library total
pnpm --filter @btl/scripts batch spring --api                    # one video, essential, quality preset
pnpm --filter @btl/scripts batch sintel --mode cinematic --api   # another mode
pnpm --filter @btl/scripts batch "sintel,spring" --api --concurrency 2 # several (quote the list in PowerShell)
pnpm --filter @btl/scripts batch my-talk --video talk.mp4 --subtitles talk.srt --extended --api  # extended description
pnpm --filter @btl/scripts review all --out C:\review            # HTML review sheets
pnpm --filter @btl/scripts library                               # rewrite apps/web/public/library.json
pnpm --filter @btl/web bundle-library                            # bundled fallback tracks + posters
```

Each run uses install id `batch-<video>-<mode>-<prompt version>` and moves on to `-2`, `-3`… if a
long quality run uses up the API's $0.05/day per-install quota (the $9 project cap still applies).
`library` lists only tracks the API serves as `complete` with the same cue count as the local
file, with URLs pinned to the pipeline version (`?version=v8`), so a later prompt bump cannot
leave the published gallery without tracks. `--preset standard` reproduces the `v4` settings
(512 px, `minimal`, 6–12 s windows); `--effort` and `--out DIR` exist for A/B runs.

### Adding a new video

A new local file (for example an MP4 you downloaded, with or without subtitles) needs no code to
describe and review:

```powershell
# no dialogue: the whole video is split into narration windows at its cuts
pnpm --filter @btl/scripts batch my-clip --video D:\clips\my-clip.mp4 --title "My Clip" --api
# with dialogue: SRT or WebVTT subtitles define the gaps between lines
pnpm --filter @btl/scripts batch my-talk --video D:\clips\talk.mp4 --subtitles D:\clips\talk.en.srt --title "My Talk" --api
pnpm --filter @btl/scripts review my-clip --out C:\review
```

The id (`my-clip`, lowercase letters, digits and dashes) becomes the API `videoId`; the track
lands in `media/my-clip.essential.json` and `.vtt` and is frozen as `complete` on the API. To
publish it in the gallery, copy the file to `media/<id>.mp4` (and subtitles to
`media/<id>.en.srt`), add an entry to `scripts/films.ts` with the public `videoUrls` the browser
will stream and the licence and credit, then run `batch <id> --api` (without `--video`),
`library` and `bundle-library`. Only add videos whose licence allows hosting and describing them.

## `library.json`

```jsonc
{
  "generatedAt", "api", "pipelineVersion": "v9",
  "totals": { "videos", "tracks", "minutes", "cues", "costUsd" },
  "videos": [{
    "id", "title", "category", "videoUrl", "subtitleUrl"?, "hasDialogue",
    "license": { "name", "url" }, "attribution", "sourcePage", "durationSeconds",
    "featured"? /* Best demos rank */, "defaultMode"? /* cinematic | learning */,
    "tracks": [{ "mode", "status", "pipelineVersion", "cueCount", "costUsd", "generatedAt",
                 "trackUrl" /* WebVTT */, "trackJsonUrl" /* core Track JSON */ }]
  }]
}
```

`subtitleUrl` is the dialogue source the batch used (SRT for every video), not a browser-ready
caption track: a `<track>` element needs WebVTT, so the gallery has to convert it or bundle VTT
files (as the demo does for _Tears of Steel_). The _Tears of Steel_ SRT lives on
download.blender.org, which some networks block.

## Quality spot-check (manual, against the keyframes)

This section is the `v3` spot-check from T12a; the `v4` follow-up is
[below](#prompt-v4-describe-only-what-is-clearly-visible). About a dozen cues across the library
were checked frame by frame. On-screen text was read correctly
("The Peach Open Movie Project Presents", "the Netherlands Film Fund", "SPRING", "Directed by
Colin Levy"); no cue uses a dialogue name or invents a place. Verified examples:

| Video                         | Time | Cue                                                                            |
| ----------------------------- | ---- | ------------------------------------------------------------------------------ |
| _Llama Drama_                 | 0:44 | Vehicles strike the llama, throwing it across the road into the field.         |
| _Gran Dillama_                | 1:46 | The llama rises, chest glowing, then fire erupts behind it.                    |
| _Sintel_                      | 0:48 | The woman grapples with a bald man in the snow.                                |
| _Sintel_ (cinematic)          | 0:18 | Text reads: The Netherlands Film Fund. A tiny figure crosses the snowy ridge.  |
| _Cosmos Laundromat_           | 9:55 | The red-haired man stops, checks his wrist device, a cigarette in his mouth.   |
| _Big Buck Bunny_              | 0:12 | A purple bird flies off a branch. Text: The Peach Open Movie Project Presents. |
| _Snowball on Mars_ (learning) | 1:13 | Moon backdrop, red numbers 1, 2.                                               |

Issues found:

- **Over-interpretation:** _Spring_ 2:34 "A mangled figure hangs from a branch" for a dark, spotted
  shape dangling in fog (probably part of the forest creature). _Sintel_ 0:29 "covers her face before a towering
  icy creature": the frame shows an icy cliff in a blizzard, so the creature is invented.
- **Paraphrased text:** the NASA eClips end disclaimer is summarised, not read verbatim, in both
  modes ("opinions … are the author's, not NASA's").
- **Repetition in timelapses:** _Mobile Launcher_ has four near-identical "rolls left and exits"
  cues; each is a new shot, but the cues add little.
- **Terse cues in short gaps** remain ("Person appears behind.", "Sheep blinks slowly." in
  _Cosmos Laundromat_).
- **Inconsistent naming of the same character** within a track (_Big Buck Bunny_'s chinchilla is
  "grey animal", then "grey mouse").
- **Lessons are sparse by nature:** the NASA eClips narration covers almost every second, so
  essential and learning tracks have only 2–4 cues; the slide content is mostly spoken already.
  `learning` reads more text than `essential` (the "NASA LAUNCHPAD" title, the numbered slide).

## Prompt v4: describe only what is clearly visible

T12e changed only the stable prompt in `packages/core/src/prompt.ts`:

- **Standard 7 (new):** never guess what an unclear thing is. A dark, blurred, fogged, tiny or
  partly visible thing is described by its visible shape, color and position ("A dark shape hangs
  in the fog.") or left out; a creature, person, attacker, body, injury or event is never inferred
  from it. Prefer saying less over guessing. The caution is only for unclear things: something
  clearly visible is named plainly ("a sheep").
- **Standard 4:** on-screen text is read exactly or not at all, never summarized; text too long
  for the gap is read from the start, stopping at a natural break.
- **Standard 8 and the registry:** one label per person or animal for the whole video; a vague
  label ("a creature") is upgraded once when a later frame shows what it is.
- **Standard 9 and the gap rules:** skip a cue that would nearly repeat a recent one; write natural
  sentences, and keep telegraphic fragments for budgets under 5 words.
- **Examples:** an ambiguous shape in fog (essential), a blur that must not become an attacker
  (cinematic), a long disclaimer read from its opening words (learning), and a repeated shot of
  the same moving vehicle that gets no cue (essential). All are free of real names and places.

Process: the problem moments were A/B tested through local `wrangler dev` first (_Sintel_ 0:00–1:00,
_Spring_ 0:00–3:20, both _Shuttle Launch Windows_ tracks, _Mobile Launcher_). The first full `v4`
pass then showed a regression: _Cosmos Laundromat_'s sheep is a backlit silhouette in its first
frame, so it became "a black fluffy creature" and, with the new one-label rule, stayed that for the
whole film, even in frames full of clearly visible sheep. The prompt was refined (name clear things
plainly, upgrade a vague label once), A/B tested again (_Cosmos_ 0:00–2:10: "a woolly sheep";
_Sintel_ 0:00–1:00), the API redeployed, the first-pass `v4` tracks deleted from D1, and all 18
tracks re-run. The table quotes that final run; every "after" cue was checked against its keyframes.

| Issue                                                | `v3` (before)                                                                                                                                            | `v4` (after)                                                                                                                                                                                                                                                                                                |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Invented creature**, _Sintel_ 0:29                 | "She grips her staff and covers her face before a towering icy creature."                                                                                | "A red-haired woman in snow clutches her cloak and looks up." Cinematic: "A red-haired woman clutches a staff against the wind." **Fixed** in every `v4` run.                                                                                                                                               |
| **Over-interpretation**, _Spring_ 2:34               | "The girl stares at dark roots. A mangled figure hangs from a branch." Cinematic: "A grey creature hangs upside down from a branch in the foggy forest." | "A dark shape hangs upside down from a tree in the fog." Cinematic: "Girl in red watches dark rocks. A pale shape hangs upside down in fog." **Fixed** in every `v4` run.                                                                                                                                   |
| **Paraphrased text**, _Shuttle Launch Windows_ 6:32  | Learning: "Disclaimer: opinions and conclusions are the author's, not NASA's or the National Institute of Aerospace's."                                  | Learning: "Text: Any opinions, findings, and conclusions or recommendations expressed in this publication are those of the author(s)", the frame's exact opening words. **Fixed.**                                                                                                                          |
|                                                      | Essential: "Disclaimer over Earth: opinions expressed are the author's, not NASA's or the National Institute of Aerospace."                              | Essential: "Text: Any opinions, findings, and conclusions or recommendations expressed in this publication are those of the author's and do not necessarily reflect the views." **Better:** verbatim except "author's" for "author(s)", but it stops mid-phrase.                                            |
| **Inconsistent naming**, _Big Buck Bunny_ chinchilla | "a grey animal" (5:34–5:51), then "the grey mouse" (6:00)                                                                                                | Cinematic keeps "the grey rodent" all film ("The grey rodent clutches the acorn beside a vine-wrapped boulder."). Essential keeps "the dark animal" ("The dark animal clutches an acorn beside a vine-wrapped rock.") but once calls the falling flying squirrel "the small dark animal". **Mostly fixed.** |
| **Repetition**, _Mobile Launcher_ timelapse          | Four cues of "rolls left and exits", e.g. "The mobile launcher rolls left and exits.", plus "The tower exits left." 17 cues.                             | Exact repeats are gone, but the content still repeats: "The mobile launcher exits the frame to the left." (1:58), "…moves left behind palm trees and exits the frame." (2:21), "…rolls left across the water at dusk." (3:22), "The launcher exits left." (3:33). 20 cues. **Not fixed.**                   |
| **Terse cues**, _Cosmos Laundromat_                  | "Person appears behind.", "Sheep blinks slowly."                                                                                                         | Gone; the shortest are "A redhead waves." and the title card. _Tears of Steel_ keeps 2-word cues in 1–2 s gaps ("He shouts.", "Hand presses."), as the rule allows. **Fixed** where the gap allows a sentence.                                                                                              |

Still open:

- **Run-to-run variance.** The same prompt does not give the same cues. _Sintel_ 0:39 (a blurred
  struggle, then a large dark figure; the attacker is shown as a bald man at 0:48) was "a blurred
  armoured figure" in the first `v4` pass and "a large dark figure" in the A/B run, but the final
  run says "A large creature lunges at the red-haired woman." (`v3`: "She grapples with the
  creature in the snow."). Likewise _Mobile Launcher_ had 14 cues in the first `v4` pass (three still about moving left)
  and 20 in the final one.
- **Repetition in timelapses** needs more than a prompt rule: every window is a new shot, so the
  model sees new keyframes each time. A deterministic near-duplicate filter on consecutive cues
  would be the next step.
- _Big Buck Bunny_ essential calls the red squirrel "a fox".
