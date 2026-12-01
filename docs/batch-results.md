# Offline batch results: _Tears of Steel_

`scripts/batch.ts` writes an audio-description track for an openly licensed film with the same
`@btl/core` pipeline the extension uses live. Run on Tue Dec 1, 2026, prompt `v1`, mode
`essential`, against the deployed API.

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
that start on a shot cut → `selectKeyframesForGap` (about one frame per 2.5 s, 2–8) → gaps packed
into ordered calls of up to 8 frames and 4 gaps → `POST /v1/describe` one call at a time so the
registry and recent cues carry forward → `media/<id>.<mode>.vtt` + `.json`. After a clean
full-film run the API track is frozen as `complete`.

## Numbers

| Run                               | Gaps (after split) | Calls | Cues | Over budget | Tokens in / cached / out         | Cost            | Per minute |
| --------------------------------- | ------------------ | ----- | ---- | ----------- | -------------------------------- | --------------- | ---------- |
| `--dry-run`, full film            | 38 → 78            | 42    | –    | –           | 134,269 / 61,500 / 12,540 (est.) | $0.01379 (est.) | $0.00113   |
| First 120 s, local `wrangler dev` | 4 → 11             | 6     | 10   | 0           | 17,149 / 6,608 / 1,791           | $0.00198        | $0.00099   |
| Full film (12:14), deployed API   | 38 → 78            | 42    | 65   | 0           | 128,462 / 71,432 / 13,363        | $0.01267        | $0.00104   |

- 520 keyframes (239 cuts) over 12:14; 266 frames were sent (all ≤ 120 KB, 512 px JPEG q70).
- All 78 gap pieces had new keyframes; 13 got no cue (the model chose to stay silent or the cue
  could not fit its budget), so 65 cues were written. **Zero cues exceed their word budget.**
- Latency 1.0–6.5 s per call, typically 1.3–2.3 s. One 60 s wait for the 30/min rate limit.
- 56% of input tokens were served from the prefix cache.
- Total spend for this task: **$0.0147** (the dry run is free). The deployed `/v1/budget` shows
  exactly the full run: $0.01267 over 42 calls.
- The estimator in `scripts/lib/plan.ts` was within 9% of the real full-film cost.

The finished track: `media/tears-of-steel.essential.vtt` locally, and
`GET /v1/tracks/tears-of-steel?mode=essential&format=vtt` on the deployed API (status `complete`,
byte-identical to the local file).

## Sample cues

| Time | Cue                                                                                                                        |
| ---- | -------------------------------------------------------------------------------------------------------------------------- |
| 0:08 | Massive rocket engines ignite, flames erupting downward.                                                                   |
| 0:45 | Text: 40 years later. A ruined, overgrown city.                                                                            |
| 1:13 | On deck, a man reads a newspaper. Headline: Roboticist creates killer robots.                                              |
| 1:49 | Through the scope, the flying ship passes over rooftops and drops from view.                                               |
| 2:27 | The shooter holds a carton beside his rifle. In a ruined cathedral, the older man hangs from an organ loft and drops down. |
| 4:17 | A translucent hologram of a woman forms on the bridge, then solidifies.                                                    |
| 5:28 | A giant robot rises through Amsterdam rooftops, tearing tiles aside.                                                       |
| 6:51 | Celia holds the young man, then turns translucent and dissolves.                                                           |
| 8:59 | Text: Memory overwrite complete, 100.00%. The robot flickers in the hologram, then the man holds its hand.                 |
| 9:46 | Stylised robot animation. Text: Written and Directed by IAN HUBERT.                                                        |

## Quality check (manual, against the keyframes)

About 10 cues were checked frame by frame. Most are accurate, in present tense and objective;
on-screen text is read verbatim (the newspaper headline, "40 years later", "Memory overwrite
complete"). Problems found:

- **Wrong identity and invented text (6:37):** "…while Celia stands behind him. Text: Celia I love
  your robot hand." The woman is a different character, and no such text is on screen; both came
  from the dialogue. The prompt should forbid tying caption names to people on screen without
  visual evidence, and forbid `Text:` unless the text is visible in a keyframe.
- **Place name:** "Amsterdam" appears in 3 cues. It isn't in the dialogue, but the newspaper
  masthead at 1:19 reads _De Amsterdammer_, so it is grounded in on-screen text, but only weakly.
- **Credits:** small rolling credit text at 512 px is misread at times (for example
  "Sergio Hasselbaank" and "Francesco Sodi"). Consider not describing end-credit gaps, or sending
  larger frames for text-heavy shots.
- **Timing:** a long gap piece can describe something that appears a few seconds after the cue
  starts (the newspaper cue starts 5 s before the paper is shown).
- **Terse cues in 2–3-word gaps** ("Hand presses.", "Eyes glow.") are within budget but carry little.
