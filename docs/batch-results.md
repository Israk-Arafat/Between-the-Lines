# Offline batch results: _Tears of Steel_

`scripts/batch.ts` writes an audio-description track for an openly licensed film with the same
`@btl/core` pipeline the extension uses live. Run on Tue Dec 1, 2026, mode `essential`, against
the deployed API: first with prompt `v1`, then with prompt `v2` after the quality fixes below, and
again with prompt `v3` (a stricter smart-pause rule, T11b), and with prompt `v4` (describe only what
is clearly visible, T12e; see [showcase.md](showcase.md#prompt-v4-describe-only-what-is-clearly-visible)).
The served track is `v4`.

_Tears of Steel_ © Blender Foundation | mango.blender.org, licensed
[CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Video: archive.org
`tears_of_steel_720p.mp4` (862×360 H.264, 76 MB). Subtitles: official English `TOS-en.srt`.

## How to run

```powershell
pnpm --filter @btl/scripts fetch-media                  # film + subtitles into media/ (gitignored)
pnpm --filter @btl/scripts batch --dry-run              # plan + cost estimate, no Ember calls
pnpm --filter @btl/scripts batch --limit-seconds 120    # first 2 minutes via local `wrangler dev`
pnpm --filter @btl/scripts batch --api                  # full film via the deployed worker
```

Flags: `--mode essential|cinematic|learning`, `--max-cost USD` (default 0.10; stops before a call
whose worst case would cross it), `--api [local|deployed|URL]`, `--install-id`. ffmpeg comes from
`@ffmpeg-installer/ffmpeg`, so no system install is needed.

How it works: ffmpeg samples 2 fps 64×36 gray thumbnails → core's `ChangeDetector` picks
keyframes → `parseSubtitles` + `planGaps` → silences over 12 s are split into pieces of 4–12 s
that start on a shot cut (since T12a: 6–12 s pieces that may talk for 60% of their time, at most
15 words; see [showcase.md](showcase.md)) → `selectKeyframesForGap` (about one frame per 2.5 s, 2–8) → gaps packed
into ordered calls of up to 8 frames and 4 gaps → `POST /v1/describe` one call at a time so the
registry and recent cues carry forward → `media/<id>.<mode>.vtt` + `.json`. After a clean
full-film run the API track is frozen as `complete`.

## Numbers

| Run                               | Gaps (after split) | Calls | Cues | Over budget | Tokens in / cached / out         | Cost            | Per minute |
| --------------------------------- | ------------------ | ----- | ---- | ----------- | -------------------------------- | --------------- | ---------- |
| `--dry-run`, full film            | 38 → 78            | 42    | –    | –           | 134,269 / 61,500 / 12,540 (est.) | $0.01379 (est.) | $0.00113   |
| First 120 s, local `wrangler dev` | 4 → 11             | 6     | 10   | 0           | 17,149 / 6,608 / 1,791           | $0.00198        | $0.00099   |
| Full film (12:14), deployed API   | 38 → 78            | 42    | 65   | 0           | 128,462 / 71,432 / 13,363        | $0.01267        | $0.00104   |
| **v2:** first 120 s, deployed API | 4 → 11             | 6     | 10   | 0           | 17,169 / 9,284 / 2,078           | $0.00186        | $0.00093   |
| **v2:** full film, deployed API   | 38 → 78            | 42    | 62   | 0           | 152,461 / 91,144 / 14,142        | $0.01357        | $0.00111   |
| **v3:** full film, deployed API   | 38 → 78            | 42    | 57   | 0           | 158,596 / 95,636 / 12,651        | $0.01300        | $0.00106   |
| **v4:** full film, deployed API   | 38 → 78            | 42    | 56   | 0           | 187,514 / 126,808 / 14,283       | $0.01372        | $0.00112   |

- 520 keyframes (239 cuts) over 12:14; 266 frames were sent (all ≤ 120 KB, 512 px JPEG q70).
- v1: all 78 gap pieces had new keyframes; 13 got no cue (the model chose to stay silent or the
  cue could not fit its budget), so 65 cues were written. v2 wrote 62 cues and suggested 1 pause;
  v3 wrote 57 and suggested **no** pause (the film has gaps for everything that matters).
  **Zero cues exceed their word budget in any run.**
- Latency 1.0–6.5 s per call, typically 1.3–2.3 s. One 60 s wait for the 30/min rate limit.
- v1: 56% of input tokens came from the prefix cache; v2 and v3: 60%. Input grew by about 570 tokens
  per call, mostly the longer v2 prefix (new rules and two negative examples), so a v2 film
  costs about 7% more ($0.00111 vs $0.00104 per minute). v3's pause rule adds about 150 tokens to
  the prefix; its run came out slightly cheaper ($0.00106) on fewer output tokens.
- Spend: v1 task **$0.0147** (the dry run is free); v2 task **$0.0165** per `/v1/budget`
  ($0.01267 → $0.02912, 52 calls including the API's word-budget retries); v3 run **$0.0130**;
  v4 run **$0.0137** (68% of input tokens cached; its prefix is about 690 tokens per call longer).
- The estimator in `scripts/lib/plan.ts` was within 9% of the real v1 full-film cost.

The finished track: `media/tears-of-steel.essential.vtt` locally, and
`GET /v1/tracks/tears-of-steel?mode=essential&format=vtt` on the deployed API (pipeline `v4`,
status `complete`). The web demo's bundled fallback
(`apps/web/public/tracks/tears-of-steel.essential.json`) is the same `v4` track. Tracks are keyed by
pipeline version, so the v1–v3 tracks are no longer served.

## Sample cues (v3)

| Time | Cue                                                                                               |
| ---- | ------------------------------------------------------------------------------------------------- |
| 0:08 | A large rocket's engines ignite, flames blasting downward.                                        |
| 0:53 | In a lab, a man works at a glowing console. Text: SIMULATION READY...                             |
| 1:13 | Inside a ship's rigging, a man lies on deck. A newspaper reads: Roboticist creates killer robots. |
| 1:49 | Through the scope, the ship sinks behind rooftops and disappears.                                 |
| 2:27 | The grey-haired man descends on a rope before a huge organ in a ruined, ivy-covered church.       |
| 4:17 | A translucent woman flickers into view on a canal bridge, then solidifies.                        |
| 5:28 | A giant robot rises over the rooftops between the domes.                                          |
| 6:51 | The woman holds his face, then dissolves into blue light.                                         |
| 8:59 | Text: Memory overwrite complete, 100.00%. The man touches the giant robot.                        |
| 9:46 | Credits roll. Written and directed by Ian Hubert.                                                 |

v3 changed only the pause rule, but cues vary from run to run: it skipped the 0:45 "40 years later"
card that v2 read, and at 8:59 it again says "Memory overwrite" where the frame shows only
"OVERWRITE COMPLETE 100.00%". The newspaper headline and the large credits were read correctly.

v4 (T12e, stricter about unclear things and verbatim text) reads that screen exactly at 8:59 ("A
holographic screen reads: Overwrite complete, 100.00%.") and restores the 0:45 card ("Text: 40
YEARS LATER."). It is more cautious with the crumpled newspaper: 1:13 "A hand holds a newspaper.
Headline: Killer Robots." reads only the line it is sure of, where v3 read the whole headline.

## Quality check (manual, against the keyframes)

About 10 v1 cues were checked frame by frame. Most were accurate, in present tense and objective;
on-screen text was read verbatim (the newspaper headline, "40 years later"). The problems below
were fixed in prompt `v2` (`packages/core/src/prompt.ts`, standards 4, 6 and 7, the registry
rule, and two negative `essential` examples), then the film was re-run and the same spots checked.

| Problem (v1)                                                                                                                                                           | Before (v1)                                                                                                             | After (v2)                                                                                                                             |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| **Wrong identity (6:37).** A name heard in the captions was attached to a different woman. v2: a name is used only when the registry or a frame ties it to one person. | 6:37 "In a dim room, the eyepatched man watches while Celia stands behind him. …"                                       | 6:37 "In a lamplit office, the eyepatched man gestures and speaks, a woman standing behind him." No cue in v2 uses a dialogue name.    |
| **Invented on-screen text (6:37).** Dialogue was turned into a `Text:` line. v2: text only when legible in a frame, never built from dialogue.                         | "… Text: Celia I love your robot hand."                                                                                 | No `Text:`. Every v2 `Text:` was checked against its frame ("Simulation ready...", "Overwrite complete 100.00%").                      |
| **Inferred place.** "Amsterdam" came from the _De Amsterdammer_ newspaper masthead. v2: a name on a newspaper or poster is not the setting.                            | 4:29 "…walks across an Amsterdam bridge." · 5:28 "A giant robot rises through Amsterdam rooftops, tearing tiles aside." | 4:29 "A young man walks across a canal bridge lined with houses." · 5:28 "Through a scope, a giant robot rises over rooftops."         |
| **Misread small credits.** Small rolling credit text at 512 px was guessed. v2: skip small or blurry text rather than guess.                                           | "Text: Cast, including Derek de Lint and Sergio Hasselbaank." · "Mango Artists, including … Francesco Sodi …"           | Only large, legible credits are read ("Produced by Ton Roosendaal", checked against the frame); the cast and artist lists are skipped. |

v2 also reads the 8:59 screen more exactly: "Overwrite complete. 100.00%" (v1 said "Memory
overwrite complete"). One small misspelling remains possible: the 120 s v2 run read the headline as
"Robotcist creates killer robots"; the full run read it correctly.

Still open:

- **Timing:** a long gap piece can describe something that appears a few seconds after the cue
  starts (the newspaper cue starts 5 s before the paper is shown).
- **Terse cues in 2–3-word gaps** ("Hand presses.", "Eyes glow.") are within budget but carry little.
