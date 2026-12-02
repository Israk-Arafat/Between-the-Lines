import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "../../../../lib/utils.ts";

export const buttonVariants = cva(
  "inline-flex cursor-pointer items-center justify-center gap-2 rounded-md font-semibold motion-safe:transition-colors disabled:cursor-not-allowed disabled:opacity-60",
  {
    variants: {
      variant: {
        default: "bg-forest text-white hover:bg-forest-deep",
        secondary: "border border-edge-strong bg-panel text-ink hover:bg-sage",
        ghost: "text-ink hover:bg-sage",
        link: "text-forest underline underline-offset-2 hover:text-forest-deep",
      },
      size: {
        default: "min-h-10 px-4 py-2 text-sm",
        sm: "min-h-8 px-3 py-1 text-sm",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

export function Button({
  className,
  variant,
  size,
  type = "button",
  ...props
}: ComponentProps<"button"> & VariantProps<typeof buttonVariants>) {
  return (
    <button type={type} className={cn(buttonVariants({ variant, size }), className)} {...props} />
  );
}
