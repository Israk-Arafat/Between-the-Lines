import { z } from "zod";

/** Structured output Muse Ember returns for one describe call. */
export const DescribeOutput = z.object({
  cues: z.array(
    z.object({
      gapId: z.string(),
      text: z.string(),
      priority: z.enum(["essential", "helpful"]),
    }),
  ),
  pause: z.object({
    needed: z.boolean(),
    afterFrame: z.number().int(),
    text: z.string(),
  }),
  registry: z.array(z.object({ key: z.string(), value: z.string() })),
});

export type DescribeOutput = z.infer<typeof DescribeOutput>;
