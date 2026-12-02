# Benchmark: reasoning effort, accuracy, timing and cost

Run Wed Dec 2, 2026, prompt **v9**, Muse Ember `muse-ember-1.0`, 10 clips × 6 arms, 1,597 cues, every
cue graded. Benchmark spend **$1.92**.

> **Headline:** **0 talk-over** and **0 over-budget** cues in all 1,597 by the narrator's word budget
> (real Windows TTS: 1–2% would run 0.4–1.8 s long without the extension's speech calibration),
> **0.1% invented** (2 cues), and **76% graded fully correct / 91% content-right** for the quality
> preset at **minimal** effort, **$0.0021 per minute**, **1.2 s** median call. The live configuration
> scores 58% / 79% at **$0.0010/min** and 1.5 s. Raising the reasoning effort (low → max) **did not
> improve accuracy** on this judge while costing up to 2.2× (high) or 6× (max) and 2–7× the latency.

## What was measured

**Test set** (fixed in [`scripts/bench/config.ts`](../scripts/bench/config.ts)): 10 excerpts of
2:30 each, two per category, 25 minutes of video in all. Only narration windows that lie fully inside
an excerpt are described.

| Category                  | Clip 1                                 | Clip 2                              | Mode                              |
| ------------------------- | -------------------------------------- | ----------------------------------- | --------------------------------- |
| Dialogue film             | _Tears of Steel_ 0:30–3:00             | _Sintel_ 2:00–4:30                  | essential                         |
| Wordless animation        | _Big Buck Bunny_ 1:00–3:30             | _Coffee Run_ 0:20–2:50              | essential                         |
| Silent film (intertitles) | _One Week_ (1920) 2:00–4:30            | _Steamboat Willie_ (1928) 1:00–3:30 | essential                         |
| Watch-me-do-it tutorial   | _No-talk marinara_ 0:30–3:00           | _Origami mouse_ 0:30–3:00           | learning                          |
| Talk-heavy tutorial       | _Blender interface overview_ 0:00–2:30 | NASA _ISS orbit_ 0:00–2:30          | learning + extended (smart pause) |

**Arms.** The same pipeline as `scripts/batch.ts` (change detection, gap planning and splitting,
frame selection, call packing, registry and recent cues carried forward, the API's one word-budget
retry), with prompt **v9**:

| Arm                       | Windows | Frames                                            | Effort  | Output cap |
| ------------------------- | ------- | ------------------------------------------------- | ------- | ---------- |
| Live (minimal, 512 px)    | 6–12 s  | change-detector keyframes, 512 px                 | minimal | 700        |
| Quality, minimal          | 3.5–8 s | sampled across the cue's speech + lead-up, 768 px | minimal | 700        |
| Quality, low              | same    | same                                              | low     | 2,500      |
| Quality, medium (offline) | same    | same                                              | medium  | 2,500      |
| Quality, high             | same    | same                                              | high    | 8,000      |
| Quality, max (3 clips)    | same    | same                                              | max     | 16,000     |

The live arm is the standard preset, which is what the extension does live; the quality arms are the
offline library preset with only the effort changed. Each of the five main arms ran **twice** on all
10 clips (replicates 1 and 2) to show run-to-run variation; `max` ran once on _Tears of Steel_,
_Big Buck Bunny_ and _One Week_. Ember was called directly from the scripts (not through the
Worker), so no served track was created or changed.

**Timing metrics** (free, computed from the cues):

- **Talk-over (estimate):** a cue's speech at 2.5 words/s runs past its gap's end by more than the
  gap's 0.2 s padding.
- **Talk-over (TTS):** the same with the **real** speech time of every cue, measured by synthesising it
  with the Windows default SAPI voice (Microsoft David) at rate 1.0, the local voice Chrome and Edge
  `speechSynthesis` use on Windows (`bench:tts`).
- **Gap coverage:** narrated seconds over the gap seconds in which the picture changed.
- **Early / late:** from the judge's evidence frames: a cue whose content only appears after its speech
  ends is _early_ by the distance to the first such frame; one whose content had already left the
  screen is _late_.
- **Over budget:** cues with more words than their gap's `maxWords` (the API drops these, so any
  non-zero count is a bug).

**Accuracy.** Ember at **high** effort grades every cue against up to 8 frames at 768 px: the frames
its describer saw plus frames sampled while the cue is spoken, each labelled _before_, _while spoken_
or _after the cue ends_. Structured output: `correct` | `partly_wrong` | `invented`, issue tags
(invented object / person or creature, wrong text, wrong name, wrong action or detail, not yet on
screen, already gone) and a note.

> **Caveat:** the judge is the same model family as the describer, so this is an automated proxy, not
> ground truth. It is strict (anything only visible ~1 s after the speech counts as _partly wrong_).
> Its self-consistency is measured below, and a human rating sheet is provided to calibrate it.

<!-- bench:tables:start -->

### Per arm

| Arm                       | Cost/min | Cues | Words/min | Correct (95% CI) | Content right¹ | Partly wrong | Invented | Latency p50 / p90 | Talk-over (est. / TTS²) | Over budget | Gap coverage³ | Flagged early/late | > 2 s off (early / late) |
| ------------------------- | -------- | ---- | --------- | ---------------- | -------------- | ------------ | -------- | ----------------- | ----------------------- | ----------- | ------------- | ------------------ | ------------------------ |
| Live (minimal, 512 px)    | $0.00100 | 224  | 48        | 58% (52%–65%)    | 79%            | 41%          | 0.4%     | 1.5 s / 3.2 s     | 0 / 4 of 205            | 0           | 43%           | 35%                | 6% (5% / 1%)             |
| Quality, minimal          | $0.00211 | 323  | 57        | 76% (71%–80%)    | 91%            | 24%          | 0.3%     | 1.2 s / 2.2 s     | 0 / 5 of 303            | 0           | 51%           | 20%                | 0% (0% / 0%)             |
| Quality, low              | $0.00289 | 338  | 60        | 70% (65%–75%)    | 89%            | 30%          | 0.0%     | 1.8 s / 3.1 s     | 0 / 5 of 316            | 0           | 53%           | 24%                | 1% (1% / 0%)             |
| Quality, medium (offline) | $0.00370 | 324  | 58        | 72% (66%–76%)    | 90%            | 28%          | 0.0%     | 2.5 s / 4.4 s     | 0 / 3 of 302            | 0           | 51%           | 24%                | 1% (1% / 0%)             |
| Quality, high             | $0.00472 | 329  | 59        | 74% (69%–79%)    | 91%            | 26%          | 0.0%     | 3.2 s / 6.0 s     | 0 / 5 of 307            | 0           | 52%           | 22%                | 1% (1% / 0%)             |
| Quality, max (3 clips)    | $0.01250 | 59   | 67        | 73% (60%–83%)    | 90%            | 27%          | 0.0%     | 8.4 s / 16.6 s    | 0 / 1 of 59             | 0           | 52%           | 24%                | 3% (3% / 0%)             |

¹ Correct, or partly wrong only because of timing (described just before it appears or after it left).  
² Real speech time of every cue with the Windows default SAPI voice at rate 1.0, against its gap (+0.2 s padding). Extended (smart-pause) cues are excluded: the player pauses for them.  
³ Narrated seconds over gap seconds in which the picture changed; windows may talk for at most 60–70% of their time by design.

### Tokens and calls

| Arm                       | Calls (retries, failed) | Input     | Cached        | Output  | of which reasoning | Sweep cost | Judge cost |
| ------------------------- | ----------------------- | --------- | ------------- | ------- | ------------------ | ---------- | ---------- |
| Live (minimal, 512 px)    | 146 (2, 1)              | 642,837   | 413,588 (64%) | 50,645  | 34,644             | $0.0499    | $0.1515    |
| Quality, minimal          | 304 (8, 0)              | 1,536,618 | 902,840 (59%) | 76,947  | 51,967             | $0.1055    | $0.2006    |
| Quality, low              | 296 (0, 0)              | 1,495,020 | 880,676 (59%) | 158,874 | 134,155            | $0.1444    | $0.2135    |
| Quality, medium (offline) | 297 (1, 1)              | 1,500,524 | 896,884 (60%) | 241,764 | 217,376            | $0.1848    | $0.2076    |
| Quality, high             | 297 (1, 0)              | 1,501,548 | 897,256 (60%) | 343,534 | 319,046            | $0.2358    | $0.2045    |
| Quality, max (3 clips)    | 51 (0, 0)               | 245,885   | 149,568 (61%) | 167,010 | 162,681            | $0.0937    | $0.0362    |

### Per category (correct / invented · cues · cost per minute)

| Clip                                                        | Live                    | Quality, minimal        | Quality, low             | Quality, medium          | Quality, high            | Quality, max            |
| ----------------------------------------------------------- | ----------------------- | ----------------------- | ------------------------ | ------------------------ | ------------------------ | ----------------------- |
| Dialogue film: _tears-of-steel_ 0:30–3:00                   | 54% / 0% · 26 · $0.0011 | 77% / 0% · 39 · $0.0026 | 70% / 0% · 40 · $0.0035  | 72% / 0% · 39 · $0.0040  | 56% / 0% · 39 · $0.0054  | 75% / 0% · 20 · $0.0106 |
| Wordless animation: _big-buck-bunny_ 1:00–3:30              | 48% / 0% · 27 · $0.0014 | 71% / 0% · 48 · $0.0034 | 67% / 0% · 48 · $0.0043  | 61% / 0% · 44 · $0.0057  | 64% / 0% · 47 · $0.0074  | 64% / 0% · 22 · $0.0176 |
| Silent film (intertitles): _one-week_ 2:00–4:30             | 67% / 0% · 24 · $0.0013 | 78% / 0% · 36 · $0.0016 | 75% / 0% · 36 · $0.0024  | 72% / 0% · 36 · $0.0038  | 86% / 0% · 36 · $0.0037  | 82% / 0% · 17 · $0.0093 |
| Watch-me-do-it tutorial: _no-talk-marinara_ 0:30–3:00       | 74% / 0% · 23 · $0.0015 | 68% / 4% · 28 · $0.0024 | 65% / 0% · 34 · $0.0035  | 74% / 0% · 31 · $0.0046  | 77% / 0% · 30 · $0.0058  | –                       |
| Talk-heavy tutorial: _blender-interface-overview_ 0:00–2:30 | 36% / 0% · 11 · $0.0003 | 83% / 0% · 12 · $0.0006 | 100% / 0% · 12 · $0.0006 | 100% / 0% · 12 · $0.0007 | 100% / 0% · 12 · $0.0009 | –                       |
| Dialogue film: _sintel_ 2:00–4:30                           | 61% / 0% · 23 · $0.0010 | 90% / 0% · 31 · $0.0021 | 72% / 0% · 32 · $0.0028  | 79% / 0% · 33 · $0.0035  | 80% / 0% · 30 · $0.0046  | –                       |
| Wordless animation: _coffee-run_ 0:20–2:50                  | 53% / 0% · 30 · $0.0012 | 77% / 0% · 44 · $0.0031 | 73% / 0% · 48 · $0.0047  | 70% / 0% · 44 · $0.0059  | 72% / 0% · 47 · $0.0083  | –                       |
| Silent film (intertitles): _steamboat-willie_ 1:00–3:30     | 27% / 5% · 22 · $0.0008 | 58% / 0% · 36 · $0.0023 | 39% / 0% · 36 · $0.0030  | 46% / 0% · 35 · $0.0037  | 50% / 0% · 36 · $0.0044  | –                       |
| Watch-me-do-it tutorial: _origami-mouse_ 0:30–3:00          | 82% / 0% · 28 · $0.0011 | 84% / 0% · 37 · $0.0021 | 87% / 0% · 38 · $0.0029  | 81% / 0% · 36 · $0.0036  | 97% / 0% · 38 · $0.0044  | –                       |
| Talk-heavy tutorial: _nasa-iss-orbit_ 0:00–2:30             | 80% / 0% · 10 · $0.0003 | 92% / 0% · 12 · $0.0008 | 86% / 0% · 14 · $0.0012  | 100% / 0% · 14 · $0.0015 | 93% / 0% · 14 · $0.0022  | –                       |

### Diminishing returns: every arm on the 3 clips the max arm ran (tears-of-steel, big-buck-bunny, one-week)

| Arm                       | Cost/min | Cues | Correct (95% CI) | Content right | Latency p50 / p90 | Reasoning tokens/call |
| ------------------------- | -------- | ---- | ---------------- | ------------- | ----------------- | --------------------- |
| Live (minimal, 512 px)    | $0.00127 | 77   | 56% (45%–66%)    | 81%           | 1.6 s / 2.9 s     | 258                   |
| Quality, minimal          | $0.00253 | 123  | 75% (66%–82%)    | 89%           | 1.2 s / 1.9 s     | 185                   |
| Quality, low              | $0.00341 | 124  | 70% (62%–78%)    | 89%           | 1.9 s / 3.5 s     | 520                   |
| Quality, medium (offline) | $0.00452 | 119  | 68% (59%–76%)    | 84%           | 2.6 s / 4.9 s     | 849                   |
| Quality, high             | $0.00553 | 122  | 68% (59%–76%)    | 87%           | 3.5 s / 5.9 s     | 1155                  |
| Quality, max (3 clips)    | $0.01250 | 59   | 73% (60%–83%)    | 90%           | 8.4 s / 16.6 s    | 3190                  |

Judge consistency (the same cues graded twice): **93%** agreement, Cohen's κ 0.85, n = 141.

Benchmark Meta spend (local ledger of direct Ember calls): **$1.9180** in 3132 calls (sweep $0.8141, judge $1.0140, probe $0.0003, judge-second $0.0896).

<!-- bench:tables:end -->

## Charts

![Accuracy vs cost per arm](benchmark/accuracy-vs-cost.svg)

![Describe-call latency by reasoning effort](benchmark/latency.svg)

![Timing error per cue](benchmark/timing-error.svg)

## Findings

1. **Effort buys latency and cost, not accuracy.** With the quality preset, fully correct is 76% at
   minimal, 70% low, 72% medium, 74% high and 73% max (3 clips); every 95% interval overlaps, and
   content-right is 89–91% in all of them. Meanwhile reasoning grows from ~170 tokens per call
   (minimal) to ~730 (medium), ~1,070 (high) and ~3,190 (max), cost per minute from $0.0021 to $0.0037, $0.0047 and
   $0.0125, and median latency from 1.2 s to 2.5 s, 3.2 s and 8.4 s. On the three clips where max ran,
   the quality arms are all within noise of each other (68–75% correct).
2. **The preset matters more than the effort.** The live arm runs at the same minimal effort but is
   18 points lower than quality-minimal (58% vs 76%, intervals do not overlap). Its frames come from
   6–12 s windows, so they reach a median 3.1 s (p90 6.1 s) past the end of the cue's speech, against
   1.4 s (2.2 s) for the quality preset's span sampling; the judge flags 35% of live cues as described
   early or late (5% by more than 2 s) against 20–24% for the quality arms (≤ 1%).
3. **Timing holds.** No cue in any arm exceeds its word budget or, at 2.5 words/s, its gap. Measured
   with a real voice (Microsoft David via SAPI, rate 1.0) speech runs a median **1.08×** the estimate,
   and 3–5 cues per arm (1–2%) would overrun by 0.4–1.8 s: mostly cues with `Text:` labels, numbers or
   capitals ("Text: 40 YEARS LATER. …") in tight gaps. The extension calibrates its speech rate and
   cuts at dialogue, which is why its live run had 0 talk-over (below).
4. **Hallucination is rare.** 2 of 1,597 cues were graded _invented_ ("The boat pulls away from the
   dock" with no boat leaving; "Water pours from one jar into the second jar" with one jar); 8 more
   carried an _invented object or creature_ tag inside an otherwise right cue. The common error is timing: most
   _partly wrong_ cues are "X, then Y" sequences whose Y happens about 1 s after the speech ends.
5. **Hardest content is fast cartoon action.** Across the quality arms, _Steamboat Willie_ scores
   39–58% (most misses are such sequences; live 27%), the dialogue films and wordless animations
   56–90%, and the tutorials and talk-heavy clips 65–100% (their pictures change slowly).
6. **Truncation is rare but real.** 2 of 1,391 describe calls hit their output cap (one live
   minimal call at 700 tokens, since minimal still spends ~240 reasoning tokens per call, and one
   medium call at 2,500), losing that call's cues.
7. **The judge is self-consistent.** Grading the same 141 cues twice agreed 93% of the time
   (Cohen's κ 0.85). Its agreement with a human is still to be measured (below).

## Recommendations (production settings were not changed)

- **Live: keep minimal.** It is the fastest arm (1.5 s p50, 3.2 s p90 per call, inside the
  extension's ~4 s look-ahead) and higher effort would add seconds without improving accuracy. The
  bigger win for live is the frame selection: sampling frames across the cue's speaking span, as the
  quality preset does, closed an 18-point gap here. Worth trying for the extension; also consider a
  live output cap of ~900 tokens.
- **Offline: the data does not support medium.** Quality-minimal was as accurate as medium (76% vs
  72%, overlapping intervals) at 57% of the cost ($0.0021 vs $0.0037 per minute) and half the latency.
  The one thing medium did slightly better is on-screen text: 1 `wrong_text` tag vs 4 for minimal
  out of ~320 cues each. **Recommendation:** switch the quality preset to `minimal` (or `low` as a
  hedge) once the human sheet confirms the judge; the earlier manual A/B that chose medium looked at
  far fewer cues.
- **Word budget:** count `Text:` labels and numerals more conservatively (or budget at ~2.3 words/s)
  for tracks played where the speech rate is not calibrated.

## Spend

| Phase                                        | USD         |
| -------------------------------------------- | ----------- |
| Describe sweep (2 replicates × 5 arms + max) | $0.8141     |
| Judge, every cue (Ember high)                | $1.0140     |
| Judge consistency pass (141 cues)            | $0.0896     |
| Effort probes                                | $0.0003     |
| **Benchmark total**                          | **$1.9180** |

The Worker's `GET /v1/budget` read **$1.8100** before and after the benchmark (direct calls do not go
through it), so the project total is **$3.73** of the $7.00 budget, not counting Ember use outside
this repo's API and scripts.

## Live path check (no new browser run)

From the extension's narration-log verification (headed Chromium, _Tears of Steel_, Windows default
`chrome.tts` voice at rate 1, see [apps/extension/README.md](../apps/extension/README.md#verification-dec-1-2026)):
**0 talk-over in 10 measured cues** (every spoken cue ended 2.1–7.7 s before its gap closed),
2 `skipped-late` (the same 11-word "Text: 40 YEARS LATER…" cue in a 6.3 s gap, twice), 0 overlap,
0 cut at dialogue; cues started 0.01–0.02 s after their gap. Before the speech-time calibration,
that same "40 YEARS LATER" cue overran by 0.43 s (1 talk-over in 9), the failure mode the TTS
column above reproduces offline.

## Human calibration

`bench:sheet` writes a self-contained HTML page with a seeded random sample of **50 cues** from the
medium arm (replicate 1): the cue, its timing, every judge frame (labelled before / while spoken / after)
and radio buttons; the judge's verdict is hidden until revealed, to avoid anchoring. Ratings save in
the browser and **Export JSON** writes `human-ratings-q-medium.json`; then

```powershell
pnpm --filter @btl/scripts bench:agree --human .\human-ratings-q-medium.json
```

prints 3-way agreement, correct-vs-not agreement and Cohen's κ between the human and the judge.
Not yet rated at the time of writing.

## Reproduce

Needs `MODEL_API_KEY` in the repo-root `.env` and the films in `media/` (`fetch-media`).

```powershell
pnpm --filter @btl/scripts bench                       # sweep, replicate 1 (skips finished runs)
pnpm --filter @btl/scripts bench --rep 2               # replicate 2
pnpm --filter @btl/scripts bench:judge                 # grade every cue (Ember high)
pnpm --filter @btl/scripts bench:judge --tag second --arms "live-minimal-512,q-medium" --clips "tears-of-steel,big-buck-bunny,one-week,no-talk-marinara,blender-interface-overview"
pnpm --filter @btl/scripts bench:tts                   # real speech time (Windows SAPI voice)
pnpm --filter @btl/scripts bench:report                # tables here + docs/benchmark/*.json, *.svg
pnpm exec biome check --write docs/benchmark.md docs/benchmark
pnpm --filter @btl/scripts bench:sheet --out .\human-rating-sheet.html
```

Every Ember call is charged to an append-only ledger (`scripts/.cache/bench/ledger.jsonl`) and the
scripts refuse a call that could take the benchmark past its $5.00 cap. Direct calls do not show in
the Worker's `GET /v1/budget`. Data: [`benchmark/results.json`](benchmark/results.json) (per-arm
metrics) and [`benchmark/cues.json`](benchmark/cues.json) (every cue with its verdict, issues, notes,
TTS time and timing offset).
