import { z } from "zod";

// ---------------------------------------------------------------------------
// Shared pieces
// ---------------------------------------------------------------------------

/** How much the narrator says: story-critical only, richer visuals, or on-screen text first. */
export const DescribeMode = z.enum(["essential", "cinematic", "learning"]);
export type DescribeMode = z.infer<typeof DescribeMode>;

/**
 * Ember reasoning effort. Live describing uses `minimal` for latency; the offline batch's quality
 * preset uses `low`, which reads pictures more carefully for a few more output tokens.
 */
export const ReasoningEffort = z.enum(["minimal", "low", "medium"]);
export type ReasoningEffort = z.infer<typeof ReasoningEffort>;

export const CuePriority = z.enum(["essential", "helpful"]);
export type CuePriority = z.infer<typeof CuePriority>;

/** One scene-continuity fact, e.g. `{ key: "woman in red coat", value: "the doctor" }`. */
export const RegistryEntry = z.object({ key: z.string(), value: z.string() });
export type RegistryEntry = z.infer<typeof RegistryEntry>;

/** A "pause the video and say this" request for an essential visual with no gap to fit in. */
export const Pause = z.object({
  needed: z.boolean(),
  /** Zero-based index of the keyframe to pause after, or -1 when no pause is needed. */
  afterFrame: z.number().int(),
  text: z.string(),
});
export type Pause = z.infer<typeof Pause>;

// ---------------------------------------------------------------------------
// Ember structured output
// ---------------------------------------------------------------------------

/**
 * Structured output Muse Ember returns for one describe call. Kept flat and non-recursive so it
 * stays within Meta's structured-output limits.
 */
export const DescribeOutput = z.object({
  cues: z.array(z.object({ gapId: z.string(), text: z.string(), priority: CuePriority })),
  pause: Pause,
  registry: z.array(RegistryEntry),
});
export type DescribeOutput = z.infer<typeof DescribeOutput>;

/** The Responses API `text.format` object for a JSON-schema constrained response. */
export interface JsonSchemaTextFormat {
  type: "json_schema";
  name: string;
  schema: Record<string, unknown>;
  strict: true;
}

/**
 * Builds a Responses API `text.format` from a Zod schema with `z.toJSONSchema`, so callers don't
 * need the openai SDK's zod helper. `$schema` and Zod's implicit safe-integer bounds are dropped.
 */
export function jsonSchemaTextFormat(schema: z.ZodType, name: string): JsonSchemaTextFormat {
  const json = stripJsonSchemaNoise(z.toJSONSchema(schema, { target: "draft-7" }));
  return { type: "json_schema", name, schema: json as Record<string, unknown>, strict: true };
}

/** `text.format` for {@link DescribeOutput}. */
export const DESCRIBE_TEXT_FORMAT: JsonSchemaTextFormat = jsonSchemaTextFormat(
  DescribeOutput,
  "describe",
);

function stripJsonSchemaNoise(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(stripJsonSchemaNoise);
  if (node === null || typeof node !== "object") return node;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    if (key === "$schema") continue;
    if (key === "minimum" && value === Number.MIN_SAFE_INTEGER) continue;
    if (key === "maximum" && value === Number.MAX_SAFE_INTEGER) continue;
    out[key] = stripJsonSchemaNoise(value);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Client → API
// ---------------------------------------------------------------------------

/** Most keyframes one describe call may carry. */
export const MAX_FRAMES = 8;
/** Largest decoded JPEG accepted per frame. */
export const MAX_FRAME_BYTES = 120 * 1024;
/** Most gaps one describe call may target. */
export const MAX_GAPS = 12;

const JPEG_DATA_URL_PREFIX = "data:image/jpeg;base64,";
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/** Decoded byte length of a base64 payload (no whitespace). */
export function base64ByteLength(base64: string): number {
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  return Math.floor((base64.length * 3) / 4) - padding;
}

/** A keyframe: its video time in seconds and a base64 JPEG data URL. */
export const Frame = z.object({
  time: z.number().nonnegative(),
  image: z
    .string()
    .max(JPEG_DATA_URL_PREFIX.length + Math.ceil(MAX_FRAME_BYTES / 3) * 4, "Frame is too large")
    .refine((url) => url.startsWith(JPEG_DATA_URL_PREFIX), "Frame must be a JPEG data URL")
    .refine((url) => {
      const payload = url.slice(JPEG_DATA_URL_PREFIX.length);
      return payload.length > 0 && payload.length % 4 === 0 && BASE64.test(payload);
    }, "Frame must be valid base64")
    .refine(
      (url) => base64ByteLength(url.slice(JPEG_DATA_URL_PREFIX.length)) <= MAX_FRAME_BYTES,
      "Frame is too large",
    ),
});
export type Frame = z.infer<typeof Frame>;

/** Mirrors `Gap` from gaps.ts. */
export const GapSchema = z
  .object({
    id: z.string().regex(/^g\d+$/),
    start: z.number().nonnegative(),
    end: z.number().nonnegative(),
    maxWords: z.number().int().nonnegative().max(200),
  })
  .refine((gap) => gap.end > gap.start, "Gap must end after it starts");

/** Body of `POST /v1/describe`. */
export const DescribeRequest = z.object({
  videoId: z.string().min(1).max(64),
  title: z.string().max(300),
  mode: DescribeMode,
  registry: z
    .array(z.object({ key: z.string().min(1).max(80), value: z.string().max(200) }))
    .max(64),
  /** Last few narrated cues, oldest first. */
  recentCues: z.array(z.string().max(300)).max(5),
  /** Caption text around the gaps, for context. */
  captions: z.string().max(2000),
  gaps: z.array(GapSchema).min(1).max(MAX_GAPS),
  frames: z.array(Frame).min(1).max(MAX_FRAMES),
  /** Defaults to `minimal`. */
  effort: ReasoningEffort.optional(),
  installId: z
    .string()
    .min(8)
    .max(64)
    .regex(/^[A-Za-z0-9_-]+$/),
});
export type DescribeRequest = z.infer<typeof DescribeRequest>;

// ---------------------------------------------------------------------------
// API → client
// ---------------------------------------------------------------------------

/** A cue placed in its gap, ready to schedule. */
export const DescribeCue = z.object({
  gapId: z.string(),
  start: z.number(),
  end: z.number(),
  text: z.string(),
  priority: CuePriority,
});
export type DescribeCue = z.infer<typeof DescribeCue>;

/** Mirrors `Usage` from cost.ts. */
export const UsageSchema = z.object({
  inputTokens: z.number().int().nonnegative(),
  cachedTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
});

/** Response of `POST /v1/describe`. */
export const DescribeResponse = z.object({
  cues: z.array(DescribeCue),
  /** Registry updates to merge into the client's registry. */
  registry: z.array(RegistryEntry),
  pause: Pause,
  usage: UsageSchema,
  costUsd: z.number().nonnegative(),
});
export type DescribeResponse = z.infer<typeof DescribeResponse>;

/** Response of `GET /v1/budget`. */
export const BudgetStatus = z.object({
  spentUsd: z.number().nonnegative(),
  capUsd: z.number().nonnegative(),
  calls: z.number().int().nonnegative(),
  avgCostPerMin: z.number().nonnegative(),
  minutesDescribed: z.number().nonnegative(),
});
export type BudgetStatus = z.infer<typeof BudgetStatus>;

/** One narrated cue in a stored track. */
export const TrackCue = z.object({
  id: z.string().optional(),
  start: z.number().nonnegative(),
  end: z.number().nonnegative(),
  text: z.string(),
  priority: CuePriority.optional(),
});
export type TrackCue = z.infer<typeof TrackCue>;

/** Response of `GET /v1/tracks/:videoId?mode=`. */
export const Track = z.object({
  videoId: z.string(),
  mode: DescribeMode,
  pipelineVersion: z.string(),
  status: z.enum(["partial", "complete"]),
  cues: z.array(TrackCue),
  costUsd: z.number().nonnegative(),
  /** ISO 8601 timestamp. */
  updatedAt: z.string(),
  /** The same cues as a WebVTT `kind="descriptions"` file. */
  vtt: z.string().optional(),
});
export type Track = z.infer<typeof Track>;
