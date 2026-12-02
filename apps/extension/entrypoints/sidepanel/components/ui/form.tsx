import type { ComponentProps } from "react";
import { cn } from "../../../../lib/utils.ts";

export function Label({ className, ...props }: ComponentProps<"label">) {
  // biome-ignore lint/a11y/noLabelWithoutControl: callers pass htmlFor or wrap the control.
  return <label className={cn("text-sm font-semibold text-ink", className)} {...props} />;
}

export function Select({ className, ...props }: ComponentProps<"select">) {
  return (
    <select
      className={cn(
        "min-h-10 w-full rounded-md border border-edge-strong bg-panel px-3 py-2 text-sm text-ink disabled:cursor-not-allowed disabled:opacity-60",
        className,
      )}
      {...props}
    />
  );
}

/** Native range input: keyboard, screen reader and touch support for free. */
export function Slider({ className, ...props }: Omit<ComponentProps<"input">, "type">) {
  return (
    <input
      type="range"
      className={cn(
        "h-6 w-full cursor-pointer accent-forest disabled:cursor-not-allowed disabled:opacity-60",
        className,
      )}
      {...props}
    />
  );
}

export function Kbd({ className, ...props }: ComponentProps<"kbd">) {
  return (
    <kbd
      className={cn(
        "rounded border border-edge bg-paper px-1.5 py-0.5 font-mono text-xs text-ink",
        className,
      )}
      {...props}
    />
  );
}
