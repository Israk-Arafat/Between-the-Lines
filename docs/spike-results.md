# Muse Ember cost spike: results

Run on **Mon Nov 30, 2026** with `scripts/spike.ts` (`pnpm spike`) against `muse-ember-1.0` at
`https://api.meta.ai/v1`, using the official `openai` SDK (7.65.0). Frames are CC BY 3.0 stills from
_Tears of Steel_ (© Blender Foundation, mango.blender.org) via Wikimedia Commons. They were
center-cropped to 16:9 to match a YouTube player and encoded as JPEG at quality 70.

**Total spike spend: $0.0037** across two runs (12 paid calls). Token counting is free.

## Recommendations

| Decision            | Choice                                                                                                 | Why                                                                                                                                                                             |
| ------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frame width         | **512 px (512×288)**                                                                                   | 211 tokens per frame. Each frame adds only about $0.00002, and 18 KB is well under the 120 KB cap. Consider 768 px only for text-heavy "learning" mode (+239 tokens per frame). |
| Frames per batch    | **4 for live mode, up to 8 for offline batch**                                                         | 4 frames return in about 1.5 s. 8 frames cost less per frame because output, not images, dominates the bill.                                                                    |
| Reasoning effort    | **`minimal`**                                                                                          | Cues were as good as `low` and stayed within word budgets. It costs about 30% less per call and is about 0.7 s faster.                                                          |
| `max_output_tokens` | **700** (not 400)                                                                                      | Reasoning tokens count against the limit. `minimal` used 371–429 output tokens, so 400 truncated 1 of 2 calls. `low` used up to 781.                                            |
| Caching             | Keep the stable prefix first, with one `prompt_cache_key` per mode and `prompt_cache_retention: "24h"` | Confirmed hits: 1,396 of 1,466 tokens (short prefix) and 4,340 of 4,344 (long prefix). Warm the cache after each deploy.                                                        |

**Measured cost per describe call (4 frames at 512 px, `minimal`, warm prefix): ≈ $0.00033.**
**Estimated cost per minute of video at ~1.5 calls/min: ≈ $0.0005, or about $0.015 for a 30-minute video.**
The $5 judge reserve covers about 15,000 calls, or roughly 10,000 minutes of live description.

## 1. Frame tokens (`POST /v1/responses/input_tokens`, free)

Baseline is a short user message with no image (166 tokens). Per-image tokens = (total − baseline) / frames.

| Request                                 | Input tokens | Tokens per image |   JPEG size |
| --------------------------------------- | -----------: | ---------------: | ----------: |
| 1 frame 384×216                         |          280 |              114 |     10.4 KB |
| **1 frame 512×288**                     |      **377** |          **211** | **17.9 KB** |
| 1 frame 768×432                         |          616 |              450 |     39.1 KB |
| 1 frame 1280×720                        |        1,364 |            1,198 |     93.7 KB |
| 1 frame 512×213 (native 2.4:1, no crop) |          320 |              154 |         n/a |
| 1 frame 512×288, `detail: "low"`        |          377 |              211 |         n/a |
| 1 frame 512×288, `detail: "high"`       |          377 |              211 |         n/a |
| 4 frames 512×288                        |        1,010 |              211 |         n/a |
| 8 frames 512×288                        |        1,854 |              211 |         n/a |

Findings:

- Tokens scale with pixel area at roughly **1 token per 730 px²**. Cost is linear in frame count, with no per-request image overhead.
- The `detail` parameter has **no effect** on token count; it's safe to omit.
- 1280 px matches Meta's documented "~1,300–1,500 tokens". The plan's 512 px guess of ~250 was close; the measured value is 211.
- The token-count endpoint reported 2,646 tokens for the full describe prompt. The billed `input_tokens` was 2,588, so the endpoint over-counts by about 2%, which is safe for a budget guard.

## 2. Prompt cache

The stable prefix (system rules + essential mode + 6 few-shot examples) is **1,594 tokens**; the full 4-frame describe prompt is 2,646.

Identical text-only requests, 3 s apart, `reasoning: minimal`:

| Prefix       | Attempt | Input | Cached |      Cost |
| ------------ | ------: | ----: | -----: | --------: |
| Short (1.6K) |       1 | 1,466 |      0 | $0.000155 |
| Short (1.6K) |       2 | 1,466 |  1,396 | $0.000020 |
| Short (1.6K) |       3 | 1,466 |  1,396 | $0.000022 |
| Long (4.5K)  |       1 | 4,344 |      0 | $0.000466 |
| Long (4.5K)  |       2 | 4,344 |  4,340 | $0.000025 |
| Long (4.5K)  |       3 | 4,344 |  4,340 | $0.000050 |

Findings:

- **Caching works at our prefix size.** It hit with a ~1.4K-token prefix, so any minimum is below that. A hit cuts cached input cost by 96%.
- **The cache takes a few seconds to become usable.** Run 1 fired four describe calls back-to-back, each starting about 1.5 s after the previous one ended, and all four reported `cached_tokens: 0`. With a 3 s gap, every repeat hit. In production, warm each mode's prefix once after deploy and let `24h` retention keep it warm.
- **Images are cached too** when they repeat exactly. In run 2, the describe calls reported 2,548 of 2,588 tokens cached because run 1 had sent the same frames. Real traffic will not repeat frames, so the cost estimates below count only the stable prefix (~1,400 tokens) as cached.

## 3. Reasoning effort: `minimal` vs `low`

4-frame audio-description prompt, structured output via `text.format` (`zodTextFormat(DescribeOutput)`, plan §5.4), `store: false`, `prompt_cache_key`, `prompt_cache_retention: "24h"`.

### Run 1: `max_output_tokens: 400` (as originally planned)

| Call              | Output | Reasoning | Latency | Status                             | Valid JSON     |
| ----------------- | -----: | --------: | ------: | ---------------------------------- | -------------- |
| minimal, frames A |    371 |       209 |  1.66 s | completed                          | ✅             |
| minimal, frames B |    400 |       228 |  1.41 s | **incomplete (max_output_tokens)** | ❌ (truncated) |
| low, frames A     |    400 |       398 |  1.47 s | **incomplete (max_output_tokens)** | ❌ (empty)     |
| low, frames B     |    400 |       398 |  1.66 s | **incomplete (max_output_tokens)** | ❌ (empty)     |

### Run 2: `max_output_tokens: 1200`

| Call              | Input | Cached* | Output | Reasoning | Latency | Valid JSON | Cues | Over word budget | Billed cost |
| ----------------- | ----: | ------: | -----: | --------: | ------: | ---------- | ---: | ---------------: | ----------: |
| minimal, frames A | 2,588 |   2,548 |    429 |       216 |  1.46 s | ✅         |    4 |                0 |   $0.000229 |
| minimal, frames B | 2,588 |   2,548 |    423 |       225 |  1.45 s | ✅         |    4 |                0 |   $0.000226 |
| low, frames A     | 2,588 |   2,548 |    781 |       606 |  2.31 s | ✅         |    4 |                0 |   $0.000405 |
| low, frames B     | 2,588 |   2,548 |    606 |       423 |  2.13 s | ✅         |    4 |                0 |   $0.000317 |

\* These hits include frames repeated from run 1 (see section 2), so they are cheaper than real traffic.

Example cues (frames A, gaps with budgets of 7 / 4 / 12 / 6 words):

| Gap     | `minimal`                               | `low`                                                   |
| ------- | --------------------------------------- | ------------------------------------------------------- |
| g1 (7)  | A beam rises over industrial Amsterdam. | A beam shoots up over industrial Amsterdam.             |
| g2 (4)  | Robotic-armed woman confronts man.      | Robotic-armed woman confronts him.                      |
| g3 (12) | A man studies a glowing brain.          | A man with device over his eye stares at exposed brain. |
| g4 (6)  | Giant robot looms over rooftops.        | Giant robot looms over Amsterdam rooftops.              |

Findings:

- `muse-ember-1.0` **accepts images and returns schema-valid JSON** whenever it isn't truncated. Constrained decoding held, and no repair logic was needed.
- `minimal` still spends **~220 reasoning tokens**; `low` spends 420–600. Reasoning, not the cue text, is the biggest single cost line.
- Quality differences are marginal: `low` is slightly more specific on g3. Both honored every word budget and produced sensible registry updates.
- **Prompt leak to fix later:** the cues say "Amsterdam" because the few-shot examples mention it. Keep few-shot examples generic so the model doesn't import details that aren't on screen.

## 4. Cost model (realistic, prefix-only cache)

`cost = fresh_input × $0.10/M + cached × $0.004/M + output × $0.50/M` (reasoning billed as output).
Assumes about 1,396 cached prefix tokens, 1,192 fresh tokens (4 frames + volatile context), and average measured output.

| Scenario                                                | Fresh in | Cached | Output | Cost per call |
| ------------------------------------------------------- | -------: | -----: | -----: | ------------: |
| **minimal, 4 frames, warm**                             |    1,192 |  1,396 |    408 |  **$0.00033** |
| minimal, 4 frames, cold                                 |    2,588 |      0 |    408 |      $0.00046 |
| low, 4 frames, warm                                     |    1,192 |  1,396 |    694 |      $0.00047 |
| minimal, 8 frames, warm (estimate: assumes same output) |    2,036 |  1,396 |    408 |      $0.00041 |

- Per frame: about $0.00008 with 4-frame batches and about $0.00005 with 8-frame batches.
- Going from 512 to 768 px adds only $0.0001 per 4-frame call. Output tokens drive cost, so trim reasoning and output before shrinking frames.
- **Per minute of video:** about 1.5 calls/min × $0.00033 ≈ **$0.0005/min**, which matches the plan's estimate.
- **$9 hard cap:** about 27,000 calls, roughly 18,000 minutes of video.

## 5. Changes to the plan

1. Set `max_output_tokens: 700` for `minimal`. 400 truncates.
2. Use the measured 211 tokens per 512 px frame in the budget guard's estimate.
3. Warm each mode's cache prefix once after deploy; back-to-back cold calls don't hit.
4. Make the few-shot examples setting-neutral.
5. Live latency is about 1.5 s for 4 frames with non-streaming `minimal`, well under the 3 s the plan assumed. The 4 s lead time has headroom.

Raw JSON for both runs is written to `scripts/.cache/` (gitignored).
