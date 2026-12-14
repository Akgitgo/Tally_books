import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** A keyboard key as a small keycap. Decorative text: the surrounding words say what the shortcut does. */
export function Kbd({ className, ...props }: ComponentProps<"kbd">) {
  return (
    <kbd
      className={cn(
        "border-border bg-muted text-foreground/80 inline-flex min-w-5 items-center justify-center rounded-[5px] border border-b-2 px-1 py-px font-sans text-[11px] leading-4 font-medium whitespace-nowrap",
        className,
      )}
      {...props}
    />
  );
}

/** A shortcut such as Ctrl + Enter: one keycap per key, joined by a plain "+" that readers pronounce as "plus". */
export function Keys({ keys }: { keys: readonly string[] }) {
  return (
    <span className="inline-flex items-center gap-0.5">
      {keys.map((key, index) => (
        <span key={key} className="inline-flex items-center gap-0.5">
          {index > 0 ? (
            <span aria-hidden="true" className="text-muted-foreground text-[11px]">
              +
            </span>
          ) : null}
          <Kbd>{key}</Kbd>
        </span>
      ))}
    </span>
  );
}
