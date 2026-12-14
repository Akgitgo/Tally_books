import Link from "next/link";
import type { ReactNode } from "react";
import { Icon } from "@/components/icons";
import { cn } from "@/lib/utils";

/**
 * One dashboard section: a bordered surface with a titled header (an h2) and an optional right-aligned link or note.
 * Sections are flat (no shadow, one level of nesting): rows inside are separated by hairlines, not by more boxes.
 */
export function Panel({
  id,
  title,
  action,
  className,
  children,
}: {
  id: string;
  title: string;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className={cn("bg-card rounded-lg border", className)}>
      <div className="flex min-h-12 items-center justify-between gap-3 border-b px-4 py-2.5">
        <h2 id={id} className="text-[15px] font-semibold">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** A small "View all"-style link with an arrow; the text carries the meaning, the arrow is decoration. */
export function PanelLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="text-primary focus-visible:ring-ring -my-2 inline-flex items-center gap-1 rounded-sm py-2 text-[13px] font-medium whitespace-nowrap underline-offset-4 outline-none hover:underline focus-visible:ring-2"
    >
      {children}
      <Icon name="arrow-right" className="size-3.5" />
    </Link>
  );
}

/** Quiet explanatory text under a figure or list. */
export function Note({ className, children }: { className?: string; children: ReactNode }) {
  return <p className={cn("text-muted-foreground text-xs leading-5", className)}>{children}</p>;
}
