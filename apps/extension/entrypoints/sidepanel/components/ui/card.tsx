import type { ComponentProps } from "react";
import { cn } from "../../../../lib/utils.ts";

export function Card({ className, ...props }: ComponentProps<"section">) {
  return (
    <section className={cn("rounded-lg border border-edge bg-panel p-4", className)} {...props} />
  );
}

export function CardTitle({ className, ...props }: ComponentProps<"h2">) {
  return (
    <h2 className={cn("font-display text-xl tracking-tight text-ink", className)} {...props} />
  );
}
