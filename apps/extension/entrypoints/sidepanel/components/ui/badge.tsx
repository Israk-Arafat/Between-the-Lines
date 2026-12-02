import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "../../../../lib/utils.ts";

export const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-xs font-semibold",
  {
    variants: {
      tone: {
        neutral: "bg-paper text-muted",
        busy: "bg-sage text-forest-deep",
        good: "bg-sage text-forest-deep",
        warn: "bg-peach text-clay",
        error: "bg-peach text-clay",
        description: "bg-peach text-clay",
        dialogue: "bg-sage text-forest",
      },
    },
    defaultVariants: { tone: "neutral" },
  },
);

export function Badge({
  className,
  tone,
  ...props
}: ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}
