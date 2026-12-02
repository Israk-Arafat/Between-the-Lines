import { describe, expect, it } from "vitest";
import { countWords } from "../src/budget.ts";
import {
  buildDescribeBody,
  buildDescribeInput,
  buildWarmupBody,
  fewShotMaxWords,
  frameGapLabel,
  type InputImagePart,
  type InputTextPart,
  MODE_GUIDES,
  promptCacheKey,
  STABLE_PREFIXES,
  SYSTEM_PROMPT,
} from "../src/prompt.ts";
import { DESCRIBE_TEXT_FORMAT, type DescribeMode, type DescribeRequest } from "../src/schemas.ts";

const MODES: DescribeMode[] = ["essential", "cinematic", "learning"];
const image = (tag: string) => `data:image/jpeg;base64,${tag}AAA`;

function request(overrides: Partial<DescribeRequest> = {}): DescribeRequest {
  return {
    videoId: "abc123",
    title: "Rooftop chase",
    mode: "essential",
    registry: [
      { key: "woman in grey jacket", value: "the pilot" },
      { key: "said", value: "red neon" },
    ],
    recentCues: ["Cue one.", "Cue two.", "Cue three.", "Cue four."],
    captions: "Wait for me!",
    gaps: [
      { id: "g4200", start: 4.2, end: 7.8, maxWords: 8 },
      { id: "g12050", start: 12.05, end: 14.1, maxWords: 4 },
    ],
    frames: [
      { time: 4.5, image: image("A") },
      { time: 12.25, image: image("B") },
    ],
    installId: "install-123",
    ...overrides,
  };
}

function userParts(req: DescribeRequest): Array<InputTextPart | InputImagePart> {
  const user = buildDescribeInput(req)[1];
  if (user?.role !== "user") throw new Error("expected a user message");
  return user.content;
}

/** Capitalized words that are not at a sentence start, outside quotes and verbatim text. */
function properNouns(text: string): string[] {
  const stripped = text.replace(/"[^"]*"/g, " ").replace(/:\s.*?(?=\.\s|\.$|$)/g, ":");
  const tokens = stripped.split(/\s+/).filter(Boolean);
  return tokens.filter((token, i) => {
    const previous = tokens[i - 1];
    return /^[A-Z][a-z]/.test(token) && previous !== undefined && !/[.!?:;]$/.test(previous);
  });
}

describe("stable prefix", () => {
  it("is byte-identical across different requests of the same mode", () => {
    for (const mode of MODES) {
      const a = buildDescribeInput(request({ mode }));
      const b = buildDescribeInput(
        request({ mode, title: "Something else", registry: [], gaps: [], frames: [] }),
      );
      expect(a[0]).toEqual({ role: "system", content: STABLE_PREFIXES[mode] });
      expect(b[0]).toEqual(a[0]);
    }
  });

  it("differs per mode but shares the system standards", () => {
    const [essential, cinematic, learning] = MODES.map((mode) => STABLE_PREFIXES[mode]);
    expect(new Set([essential, cinematic, learning]).size).toBe(3);
    const shared = essential?.slice(0, essential.indexOf("# Mode:"));
    expect(shared?.length).toBeGreaterThan(1000);
    expect(cinematic?.startsWith(shared ?? "-")).toBe(true);
    expect(learning?.startsWith(shared ?? "-")).toBe(true);
  });

  it("carries the audio-description standards", () => {
    const prefix = STABLE_PREFIXES.essential;
    for (const phrase of [
      "present tense",
      "we see",
      "the camera",
      "verbatim",
      "maxWords",
      "clearly legible",
      "do not guess",
      "is not the setting",
      "A name heard in the dialogue does not say who it belongs to",
    ]) {
      expect(prefix).toContain(phrase);
    }
  });

  it("forbids guessing at unclear things, paraphrased text, relabelling and repeats", () => {
    for (const phrase of [
      "Never guess what an unclear thing is",
      "Never infer a creature, person, attacker, body, injury or event",
      "Prefer saying less over guessing",
      "Never summarize, shorten or paraphrase on-screen text",
      "read its opening words exactly",
      "never switch the same one to a new label",
      "nearly repeat one of the recent cues",
    ]) {
      expect(SYSTEM_PROMPT).toContain(phrase);
    }
  });

  it("never names the places or people the spike saw leak into cues", () => {
    for (const mode of MODES) {
      for (const name of ["Amsterdam", "Celia", "Oude Kerk", "Tears of Steel", "Blender"]) {
        expect(STABLE_PREFIXES[mode]).not.toContain(name);
      }
    }
  });

  it("allows a pause only for information that can't wait, and rules out routine shots", () => {
    const pauses = SYSTEM_PROMPT.slice(SYSTEM_PROMPT.indexOf("# Pauses"));
    for (const phrase of [
      "only when all three hold",
      "needs to follow the content",
      "cannot wait",
      "not already said",
      "routine shot change",
      "reaction shot",
      "B-roll",
      "If in doubt, do not pause",
      "A gap with maxWords 0 is a pause check",
    ]) {
      expect(pauses).toContain(phrase);
    }
  });
});

describe("few-shot examples", () => {
  it.each(MODES)("%s has 6-8 examples, each within its own word budget", (mode) => {
    const { examples } = MODE_GUIDES[mode];
    expect(examples.length).toBeGreaterThanOrEqual(6);
    expect(examples.length).toBeLessThanOrEqual(8);
    expect(examples.some((example) => example.cue === null)).toBe(true);
    for (const example of examples) {
      if (example.cue) {
        expect(countWords(example.cue.text)).toBeLessThanOrEqual(fewShotMaxWords(example.seconds));
      }
    }
  });

  it.each(MODES)("%s has no proper names outside verbatim on-screen text", (mode) => {
    for (const example of MODE_GUIDES[mode].examples) {
      expect(properNouns(example.keyframe)).toEqual([]);
      expect(properNouns(example.cue?.text ?? "")).toEqual([]);
    }
  });

  it("flags a place name in a cue", () => {
    expect(properNouns("A beam rises over industrial Amsterdam.")).toEqual(["Amsterdam."]);
  });
});

describe("buildDescribeInput", () => {
  it("puts volatile text after the prefix, then labelled frames last", () => {
    const parts = userParts(request());
    const [text, ...frames] = parts;
    expect(text?.type).toBe("input_text");
    const volatile = (text as InputTextPart).text;
    expect(volatile).toContain('Video title: "Rooftop chase"');
    expect(volatile).toContain(
      'Registry: {"woman in grey jacket":"the pilot","said":["red neon"]}',
    );
    expect(volatile).toContain('Nearby dialogue: "Wait for me!"');
    expect(volatile).toContain("- g4200: 4.2s to 7.8s, maxWords 8");
    expect(volatile).toContain("- g12050: 12.05s to 14.1s, maxWords 4");
    expect(frames).toEqual([
      { type: "input_text", text: "Keyframe 0 at 4.5s, in gap g4200, 0.3s after it starts:" },
      { type: "input_image", image_url: image("A"), detail: "auto" },
      { type: "input_text", text: "Keyframe 1 at 12.25s, in gap g12050, 0.2s after it starts:" },
      { type: "input_image", image_url: image("B"), detail: "auto" },
    ]);
    expect(STABLE_PREFIXES.essential).not.toContain("Rooftop chase");
  });

  it("labels keyframes before, between and after the gaps", () => {
    const gaps = request().gaps;
    expect(frameGapLabel(3.7, gaps)).toBe("0.5s before gap g4200 starts");
    expect(frameGapLabel(9, gaps)).toBe("3.05s before gap g12050 starts");
    expect(frameGapLabel(15, gaps)).toBe("0.9s after gap g12050 ends");
  });

  it("shows the last five recent cues", () => {
    const volatile = (
      userParts(
        request({ recentCues: ["Cue zero.", "Cue one.", "Cue two.", "Cue three."] }),
      )[0] as InputTextPart
    ).text;
    expect(volatile).toContain("- Cue zero.\n- Cue one.\n- Cue two.\n- Cue three.");
  });

  it("says when there are no recent cues", () => {
    const volatile = (userParts(request({ recentCues: [] }))[0] as InputTextPart).text;
    expect(volatile).toContain("Recent cues: none");
  });

  it("rejects more than 8 frames", () => {
    const frames = Array.from({ length: 9 }, (_, i) => ({ time: i, image: image("C") }));
    expect(() => buildDescribeInput(request({ frames }))).toThrow(RangeError);
    expect(() => buildDescribeInput(request({ frames: frames.slice(0, 8) }))).not.toThrow();
  });
});

describe("request bodies", () => {
  it("uses the recommended settings and a per-mode cache key", () => {
    const body = buildDescribeBody(request({ mode: "cinematic" }));
    expect(body).toMatchObject({
      model: "muse-ember-1.0",
      reasoning: { effort: "minimal" },
      max_output_tokens: 700,
      store: false,
      prompt_cache_key: "btl-describe-cinematic-v8",
      prompt_cache_retention: "24h",
      text: { format: DESCRIBE_TEXT_FORMAT },
    });
    expect(body.input).toEqual(buildDescribeInput(request({ mode: "cinematic" })));
  });

  it("raises the output cap when the batch asks for more reasoning", () => {
    const body = buildDescribeBody(request({ effort: "low" }));
    expect(body.reasoning).toEqual({ effort: "low" });
    expect(body.max_output_tokens).toBeGreaterThan(700);
    expect(body.prompt_cache_key).toBe("btl-describe-essential-v8");
  });

  it("warms the same prefix under the same cache key", () => {
    for (const mode of MODES) {
      const warmup = buildWarmupBody(mode);
      expect(warmup.prompt_cache_key).toBe(promptCacheKey(mode));
      expect(warmup.input[0]).toEqual({ role: "system", content: STABLE_PREFIXES[mode] });
    }
  });
});
