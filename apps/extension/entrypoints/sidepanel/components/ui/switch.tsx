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
        "relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border-2 motion-safe:transition-colors disabled:cursor-not-allowed disabled:opacity-60",
        checked ? "border-forest bg-forest" : "border-edge-strong bg-panel",
        className,
      )}
      {...props}
    >
      <span
        aria-hidden="true"
        className={cn(
          "block size-5 rounded-full shadow motion-safe:transition-transform",
          checked ? "translate-x-5.5 bg-white" : "translate-x-0.5 bg-edge-strong",
        )}
      />
    </button>
  );
}
