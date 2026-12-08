"use client";

import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/cn";

/**
 * Gold is reserved for the ONE primary action on a screen. Everything else is
 * outlined or quiet - a page where three buttons are gold has no primary
 * action at all.
 */
const button = cva(
  "inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold",
  {
    variants: {
      variant: {
        primary: "bg-gold text-[#1a1a1a] hover:bg-[#e0bd4a]",
        outline:
          "border border-line text-cream hover:border-gold/60 hover:bg-card-hover",
        ghost: "text-dim hover:bg-card-hover hover:text-cream",
        danger:
          "border border-error/40 bg-error-wash text-cream hover:border-error",
      },
      size: {
        sm: "h-9 px-3 text-sm",
        md: "h-11 px-4 text-sm",
        /** Counter-sized. Use on the billing screen. */
        lg: "h-[52px] px-5 text-base",
      },
    },
    defaultVariants: { variant: "outline", size: "md" },
  },
);

export type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> &
  VariantProps<typeof button>;

export function Button({ className, variant, size, ...props }: ButtonProps) {
  return (
    <button className={cn(button({ variant, size }), className)} {...props} />
  );
}
