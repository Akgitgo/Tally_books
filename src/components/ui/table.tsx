import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/**
 * Data table pieces. The wrapper scrolls horizontally on narrow screens (`relative` is required: visually hidden
 * `sr-only` labels inside would otherwise widen the page) and is focusable so keyboard users can scroll it.
 */
export function TableWrap({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      // A scrollable region must be keyboard focusable (WCAG 2.1.1).
      tabIndex={0}
      className={cn("bg-card relative overflow-x-auto rounded-xl border shadow-xs", className)}
      {...props}
    />
  );
}

export function Table({ className, ...props }: ComponentProps<"table">) {
  return <table className={cn("w-full min-w-max text-left text-sm", className)} {...props} />;
}

export function THead({ className, ...props }: ComponentProps<"thead">) {
  return <thead className={cn("bg-muted/60 text-muted-foreground text-xs font-medium", className)} {...props} />;
}

export function TBody({ className, ...props }: ComponentProps<"tbody">) {
  return <tbody className={cn("divide-y", className)} {...props} />;
}

export function Th({ className, scope = "col", ...props }: ComponentProps<"th">) {
  return <th scope={scope} className={cn("px-4 py-2.5 font-medium whitespace-nowrap", className)} {...props} />;
}

export function Td({ className, ...props }: ComponentProps<"td">) {
  return <td className={cn("px-4 py-3 align-top", className)} {...props} />;
}
