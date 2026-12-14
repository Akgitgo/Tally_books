"use client";

import { Tooltip as TooltipPrimitive } from "radix-ui";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * A short label for an icon-only control, shown on hover and keyboard focus (and announced through
 * `aria-describedby`). It supplements an accessible name, it never replaces one: the trigger must still carry its own
 * `aria-label` or visible text. `children` must be ONE element that accepts a ref (a button or link).
 *
 * Positioning is applied through the CSSOM when the tip opens (nothing is server-rendered), so the production
 * Content-Security-Policy (no inline `style=""` attributes) is not affected.
 */
export function Tooltip({
  content,
  children,
  side = "bottom",
  delayDuration = 400,
  contentClassName,
}: {
  content: ReactNode;
  children: ReactNode;
  side?: "top" | "right" | "bottom" | "left";
  delayDuration?: number;
  /** Extra classes for the tip, e.g. `lg:hidden` when the control shows a text label from `lg` up. */
  contentClassName?: string;
}) {
  return (
    <TooltipPrimitive.Provider delayDuration={delayDuration} skipDelayDuration={150}>
      <TooltipPrimitive.Root>
        <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
        <TooltipPrimitive.Portal>
          <TooltipPrimitive.Content
            side={side}
            sideOffset={6}
            className={cn(
              "bg-foreground text-background z-[60] max-w-64 rounded-md px-2 py-1 text-xs font-medium shadow-sm motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-150",
              contentClassName,
            )}
          >
            {content}
          </TooltipPrimitive.Content>
        </TooltipPrimitive.Portal>
      </TooltipPrimitive.Root>
    </TooltipPrimitive.Provider>
  );
}
