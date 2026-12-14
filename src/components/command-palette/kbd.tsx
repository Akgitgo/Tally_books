import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** A keyboard key cap for shortcut hints. Tokens only; the palette's own atom (not part of the shared UI set). */
export function Kbd({ className, ...props }: ComponentProps<"kbd">) {
  return (
    <kbd
      className={cn(
        "border-border bg-muted text-muted-foreground inline-flex h-5 min-w-5 items-center justify-center rounded border px-1 font-sans text-[0.7rem] leading-none font-medium",
        className,
      )}
      {...props}
    />
  );
}
