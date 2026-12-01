import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "../../../../lib/utils.ts";

export const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap",
  {
    variants: {
      tone: {
        neutral: "bg-slate-700 text-slate-50",
        busy: "bg-sky-300 text-slate-950",
        good: "bg-emerald-300 text-slate-950",
        warn: "bg-amber-300 text-slate-950",
        error: "bg-rose-300 text-slate-950",
        description: "rounded bg-amber-300 text-slate-950",
        dialogue: "rounded bg-slate-700 text-slate-50",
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
