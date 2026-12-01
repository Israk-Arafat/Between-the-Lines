import type { DescribeOutput, DescribeRequest } from "@btl/core";

/** For tests that never touch D1; any use fails loudly. */
export const NO_DB = new Proxy({} as D1Database, {
  get() {
    throw new Error("this test does not expect D1 to be used");
  },
});

/** A schema-valid (not decodable) JPEG data URL; Ember is mocked in tests. */
export const TINY_JPEG = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==";

export function describeRequest(overrides: Partial<DescribeRequest> = {}): DescribeRequest {
  return {
    videoId: "tears-of-steel",
    title: "Tears of Steel",
    mode: "essential",
    registry: [],
    recentCues: [],
    captions: "You're the only one who can stop it.",
    gaps: [
      { id: "g1000", start: 1, end: 4, maxWords: 6 },
      { id: "g8000", start: 8, end: 11, maxWords: 5 },
    ],
    frames: [
      { time: 0.5, image: TINY_JPEG },
      { time: 7.5, image: TINY_JPEG },
    ],
    installId: "install-1234",
    ...overrides,
  };
}

export function describeOutput(overrides: Partial<DescribeOutput> = {}): DescribeOutput {
  return {
    cues: [
      { gapId: "g1000", text: "A robot stands on a bridge.", priority: "essential" },
      { gapId: "g8000", text: "Soldiers raise their rifles.", priority: "helpful" },
    ],
    pause: { needed: false, afterFrame: -1, text: "" },
    registry: [{ key: "robot", value: "giant robot on bridge" }],
    ...overrides,
  };
}

/** A Responses API body as Meta returns it. */
export function responsesBody(
  output: unknown,
  extra: { status?: string; incompleteReason?: string; text?: string } = {},
) {
  return {
    id: "resp_test",
    object: "response",
    created_at: 0,
    model: "muse-ember-1.0",
    status: extra.status ?? "completed",
    incomplete_details: extra.incompleteReason ? { reason: extra.incompleteReason } : null,
    output: [
      {
        type: "message",
        id: "msg_test",
        role: "assistant",
        status: "completed",
        content: [
          {
            type: "output_text",
            text: extra.text ?? JSON.stringify(output),
            annotations: [],
          },
        ],
      },
    ],
    usage: {
      input_tokens: 2000,
      input_tokens_details: { cached_tokens: 1400 },
      output_tokens: 400,
      output_tokens_details: { reasoning_tokens: 220 },
      total_tokens: 2400,
    },
  };
}
