# Showcase library

Thirteen openly licensed videos with finished audio-description tracks, written offline by
`scripts/batch.ts` with the same `@btl/core` pipeline the extension uses live and served by the
deployed API. Run on Tue Dec 1, 2026 with prompt `v3`. The gallery's machine-readable manifest is
[`apps/web/public/library.json`](../apps/web/public/library.json).

## The library

| Video                                                     | Category                          | Length | Licence       | Mode      | Cues | Narrated | Cost     |
| --------------------------------------------------------- | --------------------------------- | ------ | ------------- | --------- | ---- | -------- | -------- |
| _Tears of Steel_                                          | Live-action sci-fi                | 12:14  | CC BY 3.0     | essential | 57   | 32%      | $0.01300 |
| _Sintel_                                                  | Animated fantasy                  | 14:48  | CC BY 3.0     | essential | 70   | 28%      | $0.01445 |
|                                                           |                                   |        |               | cinematic | 84   | 38%      | $0.01640 |
| _Cosmos Laundromat: First Cycle_                          | Animated drama                    | 12:10  | CC BY 4.0     | essential | 45   | 21%      | $0.00941 |
| _Big Buck Bunny_                                          | Animated comedy, no dialogue      | 9:56   | CC BY 3.0     | essential | 51   | 35%      | $0.01118 |
|                                                           |                                   |        |               | cinematic | 56   | 41%      | $0.01290 |
| _Spring_                                                  | Animated fantasy, no dialogue     | 7:44   | CC BY 4.0     | essential | 43   | 36%      | $0.00837 |
|                                                           |                                   |        |               | cinematic | 46   | 43%      | $0.00964 |
| _Caminandes 1: Llama Drama_                               | Animated short, no dialogue       | 1:30   | CC BY 3.0     | essential | 7    | 27%      | $0.00148 |
| _Caminandes 2: Gran Dillama_                              | Animated short, no dialogue       | 2:26   | CC BY 3.0     | essential | 14   | 41%      | $0.00273 |
| _Biomining in Space_                                      | Science explainer (NASA)          | 1:36   | Public domain | essential | 1    | 2%       | $0.00034 |
| _Real World: Calculating Shuttle Launch Windows_          | Math lesson (NASA eClips)         | 6:48   | Public domain | essential | 2    | 2%       | $0.00070 |
|                                                           |                                   |        |               | learning  | 3    | 3%       | $0.00068 |
| _Launchpad: Phase Diagrams … Snowball on Mars_            | Science lesson (NASA eClips)      | 7:18   | Public domain | essential | 3    | 2%       | $0.00109 |
|                                                           |                                   |        |               | learning  | 4    | 3%       | $0.00124 |
| _Real World: Keeping the ISS in Orbit_                    | Math lesson (NASA eClips)         | 5:38   | Public domain | essential | 2    | 2%       | $0.00069 |
| _Timelapse: Space Shuttle Discovery … Mate/Demate Device_ | Space footage (NASA), no dialogue | 2:08   | Public domain | essential | 11   | 31%      | $0.00256 |
| _Time Lapse: Mobile Launcher Moves_                       | Space footage (NASA), no dialogue | 4:18   | Public domain | essential | 17   | 27%      | $0.00397 |

**Totals:** 13 videos, 88.6 minutes, 18 tracks, 516 cues, **zero cues over their word budget**,
zero failed calls. "Narrated" is the share of the running time the cues take to speak at 2.5 words
per second. All 18 tracks are `complete` (pipeline `v3`) on the deployed API.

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

The _Tears of Steel_ track is the `v3` run from T11b ($0.01300) and was not re-run. Films cost
$0.0008–0.0013 per minute; the NASA lessons cost $0.0001–0.0002 per minute because their
narration leaves almost no gaps. The dry-run estimate never came in under an essential run: films
were within 20%, while short videos were overestimated by up to 45% (the estimator assumes a cold
cache on the first call). Cinematic tracks cost 13–15% more than essential.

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
  "generatedAt", "api", "pipelineVersion": "v3",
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

About a dozen cues across the library were checked frame by frame. On-screen text was read correctly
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
