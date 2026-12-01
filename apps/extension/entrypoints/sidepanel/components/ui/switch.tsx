import type { ComponentProps } from "react";
import { cn } from "../../../../lib/utils.ts";

type SwitchProps = Omit<ComponentProps<"button">, "onChange" | "role"> & {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
};

/** shadcn-style switch: a `role="switch"` button, labelled with `<label htmlFor>`. */
export function Switch({ checked, onCheckedChange, className, ...props }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        "relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border-2 motion-safe:transition-colors disabled:cursor-not-allowed disabled:opacity-60",
        checked ? "border-amber-300 bg-amber-300" : "border-slate-400 bg-slate-700",
        className,
      )}
      {...props}
    >
      <span
        aria-hidden="true"
        className={cn(
          "block size-5 rounded-full shadow motion-safe:transition-transform",
          checked ? "translate-x-5.5 bg-slate-950" : "translate-x-0.5 bg-slate-100",
        )}
      />
    </button>
  );
}
