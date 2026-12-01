# Showcase library

Thirteen openly licensed videos with finished audio-description tracks, written offline by
`scripts/batch.ts` with the same `@btl/core` pipeline the extension uses live and served by the
deployed API. Run on Tue Dec 1, 2026, first with prompt `v3` (T12a) and then with prompt `v4`
(T12e, [stricter about what is visible](#prompt-v4-describe-only-what-is-clearly-visible)). The
served tracks are `v4`. The gallery's machine-readable manifest is
[`apps/web/public/library.json`](../apps/web/public/library.json).

## The library

| Video                                                     | Category                          | Length | Licence       | Mode      | Cues | Narrated | Cost     |
| --------------------------------------------------------- | --------------------------------- | ------ | ------------- | --------- | ---- | -------- | -------- |
| _Tears of Steel_                                          | Live-action sci-fi                | 12:14  | CC BY 3.0     | essential | 56   | 27%      | $0.01372 |
| _Sintel_                                                  | Animated fantasy                  | 14:48  | CC BY 3.0     | essential | 74   | 31%      | $0.01529 |
|                                                           |                                   |        |               | cinematic | 80   | 37%      | $0.01638 |
| _Cosmos Laundromat: First Cycle_                          | Animated drama                    | 12:10  | CC BY 4.0     | essential | 43   | 21%      | $0.00995 |
| _Big Buck Bunny_                                          | Animated comedy, no dialogue      | 9:56   | CC BY 3.0     | essential | 53   | 37%      | $0.01137 |
|                                                           |                                   |        |               | cinematic | 54   | 41%      | $0.01217 |
| _Spring_                                                  | Animated fantasy, no dialogue     | 7:44   | CC BY 4.0     | essential | 43   | 39%      | $0.00848 |
|                                                           |                                   |        |               | cinematic | 46   | 43%      | $0.00960 |
| _Caminandes 1: Llama Drama_                               | Animated short, no dialogue       | 1:30   | CC BY 3.0     | essential | 7    | 32%      | $0.00149 |
| _Caminandes 2: Gran Dillama_                              | Animated short, no dialogue       | 2:26   | CC BY 3.0     | essential | 13   | 35%      | $0.00293 |
| _Biomining in Space_                                      | Science explainer (NASA)          | 1:36   | Public domain | essential | 2    | 7%       | $0.00038 |
| _Real World: Calculating Shuttle Launch Windows_          | Math lesson (NASA eClips)         | 6:48   | Public domain | essential | 2    | 3%       | $0.00078 |
|                                                           |                                   |        |               | learning  | 3    | 3%       | $0.00126 |
| _Launchpad: Phase Diagrams … Snowball on Mars_            | Science lesson (NASA eClips)      | 7:18   | Public domain | essential | 3    | 2%       | $0.00155 |
|                                                           |                                   |        |               | learning  | 5    | 4%       | $0.00151 |
| _Real World: Keeping the ISS in Orbit_                    | Math lesson (NASA eClips)         | 5:38   | Public domain | essential | 3    | 2%       | $0.00072 |
| _Timelapse: Space Shuttle Discovery … Mate/Demate Device_ | Space footage (NASA), no dialogue | 2:08   | Public domain | essential | 10   | 34%      | $0.00226 |
| _Time Lapse: Mobile Launcher Moves_                       | Space footage (NASA), no dialogue | 4:18   | Public domain | essential | 20   | 33%      | $0.00436 |

**Totals (`v4`):** 13 videos, 88.6 minutes, 18 tracks, 517 cues, **zero cues over their word
budget**, zero failed calls, zero pause suggestions, $0.1142. "Narrated" is the share of the
running time the cues take to speak at 2.5 words per second. All 18 tracks are `complete`
(pipeline `v4`) on the deployed API. The `v3` library had 516 cues for $0.1108.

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

Videos stream from archive.org (all H.264/AAC MP4); subtitles come from archive.org or, for
_Sintel_, durian.blender.org. Not included: _Elephants Dream_ (only coarse auto-captions were
found, so gaps would be wrong), _Sprite Fright_ (no English subtitles), _Agent 327_ and _Charge_
(licensing unclear or no-derivatives). YouTube is never used.

## Spend

| Run                                               | Cost                                                                     |
| ------------------------------------------------- | ------------------------------------------------------------------------ |
| `--dry-run`, whole library, essential             | free (est. $0.07769 for all 13, incl. the already-done _Tears of Steel_) |
| 12 new essential tracks                           | $0.05697                                                                 |
| 3 cinematic + 2 learning tracks                   | $0.04086                                                                 |
| **T12a total** (`/v1/budget` $0.06586 → $0.16370) | **$0.09784**                                                             |
| T12e A/B runs through local `wrangler dev`        | $0.01542 (not on the deployed ledger)                                    |
| T12e first `v4` pass, all 18 tracks (discarded)   | $0.11227                                                                 |
| T12e final `v4` pass, all 18 tracks               | $0.11525                                                                 |
| **T12e total** (`/v1/budget` $0.16370 → $0.39122) | **$0.24294** incl. the local A/B runs                                    |

The `v3` _Tears of Steel_ track was the run from T11b ($0.01300); `v4` re-ran it with the rest.
Films cost $0.0008–0.0013 per minute; the NASA lessons cost $0.0001–0.0002 per minute because their
narration leaves almost no gaps. The dry-run estimate never came in under an essential run: films
were within 20%, while short videos were overestimated by up to 45% (the estimator assumes a cold
cache on the first call). Cinematic tracks cost 13–15% more than essential. `v4`'s longer prefix (about 690 more input tokens per call on _Tears of Steel_, 3,776 → 4,465,
mostly served from the prefix cache) made the library 3% dearer ($0.1142 vs $0.1108).

## Videos without dialogue

With no subtitles, `planGaps` sees the whole video as one silence. `splitLongGaps`
(`scripts/lib/plan.ts`) splits every silence over 12 s into **narration windows of 6–12 s** that
start just before a shot cut from the change detector (the cut nearest ¾ of the way into the
window), or evenly when a shot has no cut. A window may talk for only **60% of its time, at most
15 words** (12 s → 15 words, 8 s → 11, 6 s → 8), so music and sound effects keep the rest. Windows
whose keyframes add nothing new since the last window are skipped, and the model may also stay
silent. Gaps up to 12 s between lines of dialogue keep their full budget. Unit tests:
`scripts/test/plan.test.ts` ("a film without dialogue").

Result: the dialogue-free films are narrated 27–43% of the time (_Big Buck Bunny_ 63 windows → 51
cues, typically 8–13 words every 9–10 s) instead of one long cue or wall-to-wall talking. Before
this change, a 12 s piece could take 29 words.

## How to run

```powershell
pnpm --filter @btl/scripts fetch-media all                       # ~1.3 GB into media/ (gitignored)
pnpm --filter @btl/scripts batch all --dry-run --api             # per-video plan + library total
pnpm --filter @btl/scripts batch spring --api                    # one video, essential
pnpm --filter @btl/scripts batch sintel --mode cinematic --api   # another mode
pnpm --filter @btl/scripts library                               # rewrite apps/web/public/library.json
```

Each run uses install id `batch-<video>-<mode>`, so it stays inside the API's $0.05/day per-install
quota. `library` lists only tracks the API serves as `complete` with the same cue count as the
local file.

## `library.json`

```jsonc
{
  "generatedAt", "api", "pipelineVersion": "v4",
  "totals": { "videos", "tracks", "minutes", "cues", "costUsd" },
  "videos": [{
    "id", "title", "category", "videoUrl", "subtitleUrl"?, "hasDialogue",
    "license": { "name", "url" }, "attribution", "sourcePage", "durationSeconds",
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
