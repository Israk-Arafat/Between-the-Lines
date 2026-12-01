import { describe, expect, it } from "vitest";
import type { Usage } from "../src/cost.ts";
import type { Gap } from "../src/gaps.ts";
import {
  base64ByteLength,
  DESCRIBE_TEXT_FORMAT,
  DescribeOutput,
  DescribeRequest,
  DescribeResponse,
  GapSchema,
  MAX_FRAME_BYTES,
  type UsageSchema,
} from "../src/schemas.ts";

/** Base64 of `n` zero bytes. */
const zeros = (n: number) => "A".repeat(4 * Math.floor(n / 3)) + ["", "AA==", "AAA="][n % 3];
const jpeg = (bytes: number) => `data:image/jpeg;base64,${zeros(bytes)}`;

interface JsonObjectSchema {
  type: string;
  additionalProperties: boolean;
  required: string[];
  properties: Record<string, unknown>;
}

interface DescribeJsonSchema extends JsonObjectSchema {
  properties: {
    cues: { items: JsonObjectSchema };
    pause: JsonObjectSchema;
    registry: { items: JsonObjectSchema };
  };
}

function request(overrides: Partial<DescribeRequest> = {}): DescribeRequest {
  return {
    videoId: "abc123",
    title: "A short film",
    mode: "essential",
    registry: [{ key: "setting", value: "ruined bridge" }],
    recentCues: ["A woman crosses a bridge."],
    captions: "Where are you going?",
    gaps: [{ id: "g4200", start: 4.2, end: 7.8, maxWords: 8 }],
    frames: [{ time: 4.5, image: jpeg(1000) }],
    installId: "install-123",
    ...overrides,
  };
}

describe("DESCRIBE_TEXT_FORMAT", () => {
  it("is a strict json_schema format without $schema or safe-integer bounds", () => {
    expect(DESCRIBE_TEXT_FORMAT).toMatchObject({ type: "json_schema", name: "describe" });
    expect(DESCRIBE_TEXT_FORMAT.strict).toBe(true);
    const text = JSON.stringify(DESCRIBE_TEXT_FORMAT.schema);
    expect(text).not.toContain("$schema");
    expect(text).not.toContain(String(Number.MAX_SAFE_INTEGER));
  });

  it("requires every property and forbids extras at every level, without $ref", () => {
    const schema = DESCRIBE_TEXT_FORMAT.schema as unknown as DescribeJsonSchema;
    const objects: JsonObjectSchema[] = [
      schema,
      schema.properties.cues.items,
      schema.properties.pause,
      schema.properties.registry.items,
    ];
    for (const object of objects) {
      expect(object.type).toBe("object");
      expect(object.additionalProperties).toBe(false);
      expect(object.required.slice().sort()).toEqual(Object.keys(object.properties).sort());
    }
    expect(JSON.stringify(schema)).not.toContain("$ref");
  });

  it("describes what DescribeOutput parses", () => {
    const output = {
      cues: [{ gapId: "g4200", text: "She runs.", priority: "essential" }],
      pause: { needed: false, afterFrame: -1, text: "" },
      registry: [{ key: "said", value: "bridge" }],
    };
    expect(DescribeOutput.parse(output)).toEqual(output);
  });
});

describe("DescribeRequest", () => {
  it("accepts a well-formed request", () => {
    expect(DescribeRequest.safeParse(request()).success).toBe(true);
  });

  it("rejects more than 8 frames", () => {
    const frames = Array.from({ length: 9 }, (_, i) => ({ time: i, image: jpeg(100) }));
    expect(DescribeRequest.safeParse(request({ frames })).success).toBe(false);
  });

  it("rejects frames over 120 KB and accepts one exactly at the limit", () => {
    const at = request({ frames: [{ time: 0, image: jpeg(MAX_FRAME_BYTES) }] });
    const over = request({ frames: [{ time: 0, image: jpeg(MAX_FRAME_BYTES + 1) }] });
    expect(DescribeRequest.safeParse(at).success).toBe(true);
    expect(DescribeRequest.safeParse(over).success).toBe(false);
  });

  it("rejects frames that are not JPEG data URLs", () => {
    const png = request({ frames: [{ time: 0, image: "data:image/png;base64,AAAA" }] });
    const url = request({ frames: [{ time: 0, image: "https://example.com/a.jpg" }] });
    const junk = request({ frames: [{ time: 0, image: "data:image/jpeg;base64,!!!!" }] });
    for (const bad of [png, url, junk]) expect(DescribeRequest.safeParse(bad).success).toBe(false);
  });

  it("rejects unknown modes, empty gaps and gaps that end before they start", () => {
    expect(DescribeRequest.safeParse({ ...request(), mode: "verbose" }).success).toBe(false);
    expect(DescribeRequest.safeParse(request({ gaps: [] })).success).toBe(false);
    const backwards = request({ gaps: [{ id: "g5000", start: 5, end: 4, maxWords: 3 }] });
    expect(DescribeRequest.safeParse(backwards).success).toBe(false);
  });
});

describe("base64ByteLength", () => {
  it("accounts for padding", () => {
    for (const n of [0, 1, 2, 3, 4, 5]) {
      expect(base64ByteLength(zeros(n))).toBe(n);
    }
  });
});

describe("shared shapes", () => {
  it("line up with the gaps.ts and cost.ts types", () => {
    const gap: Gap = GapSchema.parse({ id: "g1000", start: 1, end: 3, maxWords: 4 });
    const usage: Usage = { inputTokens: 10, cachedTokens: 2, outputTokens: 3 } satisfies Usage;
    const parsed = DescribeResponse.parse({
      cues: [{ gapId: gap.id, start: gap.start, end: gap.end, text: "Rain.", priority: "helpful" }],
      registry: [],
      pause: { needed: false, afterFrame: -1, text: "" },
      usage: usage satisfies typeof UsageSchema._output,
      costUsd: 0.0001,
    });
    expect(parsed.usage).toEqual(usage);
  });
});
