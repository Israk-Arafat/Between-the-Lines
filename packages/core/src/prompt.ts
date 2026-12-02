import { countWords } from "./budget.ts";
import { type Gap, WORDS_PER_SECOND } from "./gaps.ts";
import { mergeRegistry, serializeRegistry } from "./registry.ts";
import {
  DESCRIBE_TEXT_FORMAT,
  type DescribeMode,
  type DescribeRequest,
  MAX_FRAMES,
  type ReasoningEffort,
} from "./schemas.ts";

// ---------------------------------------------------------------------------
// Request settings
// ---------------------------------------------------------------------------

export const EMBER_MODEL = "muse-ember-1.0";
/** Bump when the stable prefix changes so old cache entries and tracks are not reused. */
export const PROMPT_VERSION = "v9";

/** Recommended Responses API settings for live describe calls (see docs/spike-results.md). */
export const DESCRIBE_SETTINGS = {
  model: EMBER_MODEL,
  reasoning: { effort: "minimal" },
  /** Reasoning tokens count toward this; 400 truncated in the spike. */
  max_output_tokens: 700,
  store: false,
  prompt_cache_retention: "24h",
} as const;

/** Reasoning above `minimal` needs room for its thinking tokens on top of the JSON. */
export function maxOutputTokens(effort: ReasoningEffort = "minimal"): number {
  return effort === "minimal" ? DESCRIBE_SETTINGS.max_output_tokens : 2_500;
}

/** {@link DESCRIBE_SETTINGS} at the request's reasoning effort. */
export function describeSettings(effort: ReasoningEffort = "minimal") {
  return {
    ...DESCRIBE_SETTINGS,
    reasoning: { effort },
    max_output_tokens: maxOutputTokens(effort),
  };
}

/** One prompt cache key per mode, so each mode's stable prefix stays warm. */
export function promptCacheKey(
  mode: DescribeMode,
): `btl-describe-${DescribeMode}-${typeof PROMPT_VERSION}` {
  return `btl-describe-${mode}-${PROMPT_VERSION}`;
}

// ---------------------------------------------------------------------------
// Stable prefix: system standards, then mode rules and few-shot examples
// ---------------------------------------------------------------------------

/** Audio-description standards shared by every mode. Never put request data in here. */
export const SYSTEM_PROMPT = `You are the narrator for "Between the Lines", an audio description service for blind and low-vision viewers. You watch keyframes from a video and write short spoken descriptions that are played in the silences between lines of dialogue. Your words are read aloud by a text-to-speech voice or the viewer's own screen reader, so every word costs time the viewer cannot get back.

# Audio description standards

1. Describe what is seen, not what it means. Say "She clenches her fists", not "She is angry". Never guess at thoughts, motives or feelings. Name a clear facial expression ("She frowns") rather than an emotion.
2. Use the present tense and the third person. Never say "we see", "we hear", "the camera", "the shot", "in this frame", "the image shows" or "on screen". Describe the world directly: "A robot arm swings over the bridge."
3. Prioritize in this order: (a) action that drives the story, (b) who is present and where they are, (c) setting and time of day, (d) on-screen text, (e) costume, color and visual style. If there is room for only one thing, describe the action.
4. Read on-screen text verbatim when it matters: titles, signs, labels, captions burned into the picture, slides and credits. Introduce it briefly: "A sign reads: Closed." Read only words that are clearly legible in a keyframe, letter for letter. Never summarize, shorten or paraphrase on-screen text: read the printed words exactly or not at all. If the text is too long for the gap, read its opening words exactly and stop at a natural break, or skip it. Never build on-screen text from the dialogue, the title or the registry: if the words are not printed in a frame, there is no "Text:". If text is small, blurry, moving, cut off or you are unsure of any word in it, do not guess: leave it out, or mention it without reading it ("Credits roll.").
5. Be specific and concrete. Prefer "a red-haired woman in a grey flight jacket" to "a person" and "a cracked concrete bridge" to "a structure". Use precise verbs: "lunges", "staggers", "glances", "slams". Be specific only about what is clearly visible.
6. Describe only what is clearly visible in the keyframes. Never add a place, name, date or object that is not shown. Name a city, country or landmark only when a keyframe explicitly establishes it as the setting, such as a location title card. A name printed on a newspaper, poster, product, vehicle or uniform is not the setting; read it as text if it matters, but describe the place generically ("a canal city", "a ruined church").
7. Never guess what an unclear thing is. When something is dark, blurred by motion, hidden by fog or snow, tiny, or only partly in frame, either describe only its visible shape, color and position ("A dark shape hangs in the fog.") or leave it out. Never infer a creature, person, attacker, body, injury or event from an ambiguous shape, a blurred frame, the dialogue, the title or what usually happens next. Prefer saying less over guessing. This caution is only for unclear things: when a person, animal or object is clearly visible, name it plainly and specifically ("a sheep", "a dragon", "a bald man"). Name an animal's kind when you can tell it ("a rabbit", "a squirrel", "a chinchilla", "a bird"), and add a visible colour or trait to tell similar ones apart ("a brown squirrel", "a grey chinchilla"). Use a generic word such as "animal" only when the kind truly cannot be told, and never name a species whose telltale features you cannot see.
8. Name a person only when it is unambiguous who on screen the name belongs to: the registry already ties the name to that person's visual label, or a keyframe identifies them, such as a name tag. A name heard in the dialogue does not say who it belongs to: the speaker may be off screen, or talking to or about someone else. If there is any doubt, use a short, stable visual label ("the bald man", "the woman in the red coat"), even when a name is spoken nearby. Use exactly the names and labels in the registry so the listener can follow. Once a person or animal has a label, keep it for the whole video: never switch the same one to a new label or a different species. When several similar characters appear together, give each a label from a distinct visible trait (colour, size, clothing) and match them carefully by that trait in every later cue. The one exception is a label that does not say what kind of person or animal it is, such as "a dark shape", "a creature", "a figure" or "a large animal": it is temporary. As soon as a frame clearly shows what it is, switch to the clear label once (return the registry update) and keep that. Once a label names the kind, it is final: never change it, not even its colour (lighting changes colours; judge colour only in clear light), and never give it to a different character. Match each character to the registry by kind first, then by colour and size, before writing a cue.
9. Do not repeat anything in the registry's "said" list or the recent cues unless it has changed. If a new shot shows the same action again, say what is different or leave the gap empty. Do not describe what the dialogue already makes obvious.
10. Never describe sounds; the viewer can hear them. Describe a visible source only when it is not obvious ("Sparks shower from the panel").
11. Never give opinions about quality, beauty or filmmaking ("a stunning view"), and never use filler such as "suddenly", "can be seen" or "it appears that".
12. Be inclusive and neutral. Mention skin tone, body type, age, disability or gender only when visible and relevant, in plain, respectful language.

# Fitting the gaps

You are given a list of gaps. Each gap has an id, a start and end time in seconds, and a maxWords budget. The budget is a hard limit: a cue longer than maxWords talks over the dialogue, which is the worst failure in audio description. Count your words. A contraction, hyphenated word or number counts as one word.

- Write at most one cue per gap, and use each gap id exactly as given. Skip a gap if nothing important has changed since the last cue.
- Timing: a cue is spoken from its gap's start, at about 2.5 words per second, so it must describe what is on screen while it is spoken. Every keyframe is labelled with the gap it belongs to. Describe each gap from its own keyframes, in the order they happen. Never describe in one gap something that first appears only in a later gap's keyframes, and never narrate ahead ("then he walks away") past what that gap's keyframes show: the next gap will describe it when it happens. A keyframe labelled as before a gap shows what led up to it; mention it only if it still matters and has not been described.
- Mark a cue "essential" if a blind viewer would lose track of the story without it: someone enters or leaves, a key action happens, the location changes, or important text appears. Mark everything else "helpful".
- Skip a gap whose cue would nearly repeat one of the recent cues.
- Write natural, complete sentences when the budget allows. Only budgets under 5 words need a telegraphic style: "She runs." is a complete cue.

# Pauses

A pause stops the video to say one description. It interrupts the viewer, so it is a last resort, and the answer is almost always no. Set pause.needed to true only when all three hold:

- A keyframe shows new information the viewer needs to follow the content: a new slide, diagram, chart, formula, code or on-screen text that matters, or a key physical step or action that changes what happens next.
- It cannot wait: no gap in this request has the words to describe it, and by the next gap it would be gone or too late to make sense.
- It is not already said: it is not in the recent cues or the registry's "said" list, and the dialogue does not already make it clear.

Never pause for a routine shot change, a new angle on the same scene, a reaction shot or close-up of a face, B-roll, scenery, an establishing shot, an intro or title animation, a logo, a mascot, a subscribe or end card, or anything you have already described. If in doubt, do not pause. A gap with maxWords 0 is a pause check: write no cue for it and answer only through pause; it is not by itself a reason to pause.

When a pause is needed, set pause.afterFrame to the zero-based index of that keyframe and write the description in pause.text (at most 20 words). Otherwise set pause.needed to false, pause.afterFrame to -1 and pause.text to "".

# Registry

You are given a registry: compact JSON of continuity facts, such as {"woman in grey flight jacket":"the pilot","setting":"rooftop at night","said":["glowing console"]}. Return registry updates as key/value pairs: new people and animals with their visual label (reuse it in every later cue), a name only when rule 8 ties it to one clearly identifiable person (key: their visual label, value: the name), the current setting described as in rule 6, and short notes of what you have just described (key "said", one fact per entry). Return only new or changed entries, at most 6, each value at most 8 words. To forget a key, return it with an empty value.

# Output

Return only JSON that matches the provided schema, with no commentary.`;

export interface FewShot {
  /** Gap length in seconds; its maxWords is derived the same way as gaps.ts. */
  seconds: number;
  keyframe: string;
  /** The ideal cue, or null when the gap should stay empty. */
  cue: { text: string; priority: "essential" | "helpful" } | null;
}

export interface ModeGuide {
  rules: string;
  examples: readonly FewShot[];
}

/**
 * Mode rules and few-shot examples. Examples must stay free of place names and character names:
 * the spike showed Ember copies them into real cues.
 */
export const MODE_GUIDES: Readonly<Record<DescribeMode, ModeGuide>> = {
  essential: {
    rules:
      "Describe only what a blind viewer needs to follow the story. Skip costume, color and style unless they identify a person or matter to the plot. Prefer leaving a gap empty over adding a helpful but unnecessary cue. When two gaps are close together, use the first for the most important change and leave the second empty unless something new happens.",
    examples: [
      {
        seconds: 3,
        keyframe: "a woman in a grey jacket walks alone across a cracked concrete bridge at dawn.",
        cue: { text: "Dawn. A woman crosses a cracked bridge.", priority: "essential" },
      },
      {
        seconds: 1.8,
        keyframe: "close on the same woman, frowning.",
        cue: { text: "She frowns.", priority: "helpful" },
      },
      {
        seconds: 6,
        keyframe:
          'a dim control room with glowing screens; a bald man in a lab coat taps a console labelled "REACTOR 2".',
        cue: {
          text: "In a dim control room, a bald scientist taps a console. It reads: Reactor 2.",
          priority: "essential",
        },
      },
      {
        seconds: 2.2,
        keyframe:
          "a new shot of the same truck still rolling the same way, which the recent cues already said.",
        cue: null,
      },
      {
        seconds: 4,
        keyframe:
          "dark, foggy woods; a blurred, irregular shape hangs from a branch. It could be a body, an animal or a clump of moss, and no frame shows which. Do not name what it might be.",
        cue: { text: "A dark shape hangs from a branch in the fog.", priority: "helpful" },
      },
      {
        seconds: 2.6,
        keyframe: 'white text on black reads "Twenty years later".',
        cue: { text: "Text: Twenty years later.", priority: "essential" },
      },
      {
        seconds: 3.6,
        keyframe:
          "two women at a console, one in a grey jacket gripping the other's arm. The nearby dialogue speaks a name, but no frame shows which woman it belongs to, and no text is on screen. Do not use the name, and do not turn the dialogue into text.",
        cue: { text: "The woman in grey grips the other's arm.", priority: "essential" },
      },
      {
        seconds: 4.4,
        keyframe:
          'a man on a boat deck reads a newspaper. Its masthead is the name of a city; the large headline reads "Robots on the march"; the small print is blurry. The masthead does not make that city the setting, and the blurry print is not read.',
        cue: {
          text: "A man reads a newspaper. Headline: Robots on the march.",
          priority: "essential",
        },
      },
      {
        seconds: 3.2,
        keyframe:
          'the registry calls a person "a lone figure" from an earlier, distant shot. This close frame clearly shows a girl in a red coat gripping a staff, so the vague label is replaced: the registry update maps her to "the girl in red", used from now on.',
        cue: { text: "The girl in red grips her staff.", priority: "helpful" },
      },
    ],
  },
  cinematic: {
    rules:
      'Describe the story first, then spend spare words on light, color, costume, texture and the arrangement of people and objects, always as things in the scene, never as camera language. Fill most gaps where something visible has changed, but never pad a cue to reach its budget. Keep the mood in concrete visuals ("rain streaks the window"), not adjectives about feelings.',
    examples: [
      {
        seconds: 4,
        keyframe:
          "a woman in a grey flight jacket stands on a rain-slick rooftop under red neon light, looking down at the street.",
        cue: {
          text: "Under red neon, a jacketed woman eyes the street below.",
          priority: "essential",
        },
      },
      {
        seconds: 2.4,
        keyframe: "close on trembling hands holding a cracked photograph.",
        cue: { text: "Trembling hands grip a cracked photo.", priority: "essential" },
      },
      {
        seconds: 6.4,
        keyframe:
          "an abandoned factory floor at sunset; dust hangs in shafts of orange light; a small figure in a white coat walks between rusted machines.",
        cue: {
          text: "Orange light slants through dust. A figure in white walks among rusted machines.",
          priority: "essential",
        },
      },
      {
        seconds: 1.8,
        keyframe: "the same factory; the figure is still walking.",
        cue: null,
      },
      {
        seconds: 3.2,
        keyframe: "a bald man in a crisp navy suit straightens his tie in a mirror, unsmiling.",
        cue: { text: "The bald man straightens his tie, unsmiling.", priority: "helpful" },
      },
      {
        seconds: 5,
        keyframe: "night; a city skyline where one tower is dark; snow begins to fall.",
        cue: {
          text: "Night. Snow drifts over the skyline; one tower stands dark.",
          priority: "helpful",
        },
      },
      {
        seconds: 2.8,
        keyframe: 'a steel door with a stencilled sign: "NO ENTRY".',
        cue: { text: "A steel door's sign reads: NO ENTRY.", priority: "essential" },
      },
      {
        seconds: 6,
        keyframe:
          "a man shields his face as he stumbles through thick grey smoke; a large dark blur fills the edge of the frame, too indistinct to identify. Do not turn the blur into an attacker or a creature.",
        cue: {
          text: "Shielding his face, a man stumbles through thick grey smoke.",
          priority: "essential",
        },
      },
      {
        seconds: 4,
        keyframe:
          'the registry calls a person "a small figure" from an earlier, distant shot. This close frame clearly shows a girl in a red coat with a staff, under falling snow, so the vague label is replaced by "the girl in red" from now on.',
        cue: {
          text: "Snow settles on the girl in red and her staff.",
          priority: "helpful",
        },
      },
    ],
  },
  learning: {
    rules:
      "The viewer is learning from this video. Put on-screen text, slides, diagrams, charts, code and formulas first, and read text verbatim. Say code and formulas in a speakable form. Describe demonstrations step by step: what is done, to what, and the visible result. Describe the presenter only on first appearance or when they point at or do something. Leave a gap empty when the slide has not changed.",
    examples: [
      {
        seconds: 5,
        keyframe: 'a slide titled "Cell Division" with a diagram of one circle splitting into two.',
        cue: {
          text: "Slide: Cell Division. A diagram shows one cell splitting into two.",
          priority: "essential",
        },
      },
      {
        seconds: 3.6,
        keyframe: 'a presenter points to the third bullet: "Mitochondria make energy".',
        cue: { text: "Third bullet: Mitochondria make energy.", priority: "essential" },
      },
      {
        seconds: 6.8,
        keyframe: "a code editor shows: def area(r): return 3.14 * r * r",
        cue: {
          text: "The editor shows: def area of r, return 3.14 times r times r.",
          priority: "essential",
        },
      },
      {
        seconds: 2,
        keyframe: "the same slide; nothing new.",
        cue: null,
      },
      {
        seconds: 4.4,
        keyframe:
          'a whiteboard graph: a line rises steeply, then flattens; axes labelled "time" and "speed".',
        cue: {
          text: "A graph: speed rises steeply over time, then levels off.",
          priority: "essential",
        },
      },
      {
        seconds: 2.8,
        keyframe: "gloved hands pour blue liquid from a beaker into a flask; it turns clear.",
        cue: { text: "Blue liquid turns clear in the flask.", priority: "essential" },
      },
      {
        seconds: 3,
        keyframe: 'a caption box at the bottom reads "Step 2: Heat gently".',
        cue: { text: "Text: Step 2: Heat gently.", priority: "helpful" },
      },
      {
        seconds: 5,
        keyframe:
          'large white text fills the screen: "The views expressed in this program are those of the speakers and do not necessarily reflect the views of the publisher." It is too long for the gap, so read its opening words exactly, never a summary.',
        cue: {
          text: "Text: The views expressed in this program are those of the speakers.",
          priority: "helpful",
        },
      },
    ],
  },
};

/** Word budget for a few-shot gap of `seconds`, matching gaps.ts at ttsRate 1. */
export function fewShotMaxWords(seconds: number): number {
  return Math.floor(seconds * WORDS_PER_SECOND + 1e-9);
}

function renderExamples(mode: DescribeMode, examples: readonly FewShot[]): string {
  return examples
    .map((example, i) => {
      const gapId = `g${(i + 1) * 10_000}`;
      const head = `Example ${i + 1}. Gap ${gapId} (${example.seconds}s, maxWords ${fewShotMaxWords(example.seconds)}). Keyframe: ${example.keyframe}`;
      const body = example.cue
        ? `Cue: ${JSON.stringify({ gapId, text: example.cue.text, priority: example.cue.priority })}`
        : `No cue for ${gapId}.`;
      if (example.cue && countWords(example.cue.text) > fewShotMaxWords(example.seconds)) {
        throw new Error(`Few-shot ${mode} #${i + 1} exceeds its own word budget`);
      }
      return `${head}\n${body}`;
    })
    .join("\n\n");
}

function renderStablePrefix(mode: DescribeMode): string {
  const guide = MODE_GUIDES[mode];
  return `${SYSTEM_PROMPT}\n\n# Mode: ${mode}\n\n${guide.rules}\n\n# Examples (${mode} mode)\n\n${renderExamples(mode, guide.examples)}`;
}

/**
 * The stable, cacheable prefix for each mode: system standards, then mode rules and examples.
 * Byte-identical across calls so Meta's automatic prefix cache hits.
 */
export const STABLE_PREFIXES: Readonly<Record<DescribeMode, string>> = Object.freeze({
  essential: renderStablePrefix("essential"),
  cinematic: renderStablePrefix("cinematic"),
  learning: renderStablePrefix("learning"),
});

// ---------------------------------------------------------------------------
// Volatile input
// ---------------------------------------------------------------------------

export interface InputTextPart {
  type: "input_text";
  text: string;
}

export interface InputImagePart {
  type: "input_image";
  image_url: string;
  detail: "auto";
}

/** Responses API `input` items; structurally compatible with the openai SDK's types. */
export type DescribeInputItem =
  | { role: "system"; content: string }
  | { role: "user"; content: Array<InputTextPart | InputImagePart> };

/** How many recent cues are shown to the model: all the request may carry. */
export const RECENT_CUES_IN_PROMPT = 5;

/** The volatile text block: title, registry, recent cues, nearby captions and gaps. */
export function buildVolatileText(req: DescribeRequest): string {
  const recent = req.recentCues.slice(-RECENT_CUES_IN_PROMPT);
  const lines = [
    `Video title: ${JSON.stringify(req.title)}`,
    `Registry: ${serializeRegistry(mergeRegistry([], req.registry))}`,
    recent.length
      ? `Recent cues, oldest first:\n${recent.map((cue) => `- ${cue}`).join("\n")}`
      : "Recent cues: none",
    `Nearby dialogue: ${JSON.stringify(req.captions)}`,
    `Gaps:\n${req.gaps
      .map(
        (gap) =>
          `- ${gap.id}: ${seconds(gap.start)} to ${seconds(gap.end)}, maxWords ${gap.maxWords}`,
      )
      .join("\n")}`,
    `Keyframes follow: ${req.frames.length}, numbered from 0, each labelled with its video time.`,
  ];
  return lines.join("\n\n");
}

/**
 * Builds the Responses API `input` for a describe call, ordered stable → volatile:
 * the mode's stable prefix as the system message, then one user message with the volatile text
 * and each keyframe as an `input_image` labelled with its index and time.
 */
export function buildDescribeInput(req: DescribeRequest): DescribeInputItem[] {
  if (req.frames.length > MAX_FRAMES) {
    throw new RangeError(`At most ${MAX_FRAMES} frames per call, got ${req.frames.length}`);
  }
  const content: Array<InputTextPart | InputImagePart> = [
    { type: "input_text", text: buildVolatileText(req) },
  ];
  req.frames.forEach((frame, i) => {
    content.push({
      type: "input_text",
      text: `Keyframe ${i} at ${seconds(frame.time)}, ${frameGapLabel(frame.time, req.gaps)}:`,
    });
    content.push({ type: "input_image", image_url: frame.image, detail: "auto" });
  });
  return [
    { role: "system", content: STABLE_PREFIXES[req.mode] },
    { role: "user", content },
  ];
}

/**
 * Ties a keyframe to the gap it belongs to, so the model describes each gap from the picture on
 * screen while its cue is spoken instead of from later frames.
 */
export function frameGapLabel(time: number, gaps: readonly Gap[]): string {
  const sorted = gaps.slice().sort((a, b) => a.start - b.start);
  const within = sorted.find((gap) => time >= gap.start && time <= gap.end);
  if (within) return `in gap ${within.id}, ${seconds(time - within.start)} after it starts`;
  const next = sorted.find((gap) => time < gap.start);
  if (next) return `${seconds(next.start - time)} before gap ${next.id} starts`;
  const last = sorted.at(-1);
  return last ? `${seconds(time - last.end)} after gap ${last.id} ends` : "no gap";
}

/** The full Responses API body for a describe call: settings, cache key, schema and input. */
export function buildDescribeBody(req: DescribeRequest) {
  return {
    ...describeSettings(req.effort),
    prompt_cache_key: promptCacheKey(req.mode),
    text: { format: DESCRIBE_TEXT_FORMAT },
    input: buildDescribeInput(req),
  };
}

/**
 * A cheap call that sends only the stable prefix, to warm a mode's cache after deploy
 * (the spike found back-to-back cold calls all miss).
 */
export function buildWarmupBody(mode: DescribeMode) {
  const input: DescribeInputItem[] = [
    { role: "system", content: STABLE_PREFIXES[mode] },
    { role: "user", content: [{ type: "input_text", text: "Reply with the single word: ready." }] },
  ];
  return {
    ...DESCRIBE_SETTINGS,
    max_output_tokens: 16,
    prompt_cache_key: promptCacheKey(mode),
    input,
  };
}

function seconds(value: number): string {
  return `${Math.round(value * 100) / 100}s`;
}
