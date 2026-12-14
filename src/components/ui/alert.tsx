import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

const alertVariants = cva("rounded-lg border px-4 py-3 text-sm", {
  variants: {
    variant: {
      info: "border-info/25 bg-info-soft text-foreground",
      success: "border-success/30 bg-success-soft text-foreground",
      warning: "border-warning/30 bg-warning-soft text-foreground",
      error: "border-destructive/30 bg-danger-soft text-foreground",
    },
  },
  defaultVariants: { variant: "info" },
});

/**
 * Inline message. Pass `role="alert"` for errors that must interrupt a screen reader, `role="status"` for polite
 * confirmations (the form helpers do this). The component does not choose a role itself on purpose.
 */
export function Alert({ className, variant, ...props }: ComponentProps<"div"> & VariantProps<typeof alertVariants>) {
  return <div data-slot="alert" className={cn(alertVariants({ variant }), className)} {...props} />;
}

export { alertVariants };
