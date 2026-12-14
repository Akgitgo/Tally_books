import Link from "next/link";
import type { ReactNode } from "react";
import { Icon } from "@/components/icons";
import { cn } from "@/lib/utils";
import { chipActiveClass, chipClass, chipGroupClass, chipIdleClass } from "./styles";

/**
 * The row above a table: a search box, the filters, and the actions. Each slot is optional. It wraps instead of
 * overflowing, so at 360px the search takes a full line and the filters flow underneath.
 */
export function Toolbar({
  search,
  filters,
  actions,
  className,
}: {
  search?: ReactNode;
  filters?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  if (!search && !filters && !actions) return null;
  return (
    <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-2.5", className)}>
      {search ? <div className="w-full sm:w-72">{search}</div> : null}
      {filters ? <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">{filters}</div> : null}
      {actions ? <div className="flex flex-wrap items-center gap-2 sm:ml-auto">{actions}</div> : null}
    </div>
  );
}

/** The short visible name in front of a group of chips. */
export function ChipLabel({ children }: { children: ReactNode }) {
  return <span className="text-muted-foreground shrink-0 text-xs font-medium">{children}</span>;
}

export interface ChipOption {
  label: string;
  /** `null` is the "everything" option. */
  value: string | null;
  href: string;
}

/**
 * A row of links that filter a list by one value (the current one carries `aria-current="page"`, a tick and a
 * stronger fill: never colour alone). The filter lives in the URL, so it works without JavaScript and can be shared.
 */
export function FilterChips({
  label,
  heading,
  options,
  current,
}: {
  /** The accessible name of the group ("Filter by status"). */
  label: string;
  /** Optional short visible name in front of the chips ("Status"). */
  heading?: string;
  options: readonly ChipOption[];
  current: string | null;
}) {
  return (
    <nav aria-label={label} className={chipGroupClass}>
      {heading ? <ChipLabel>{heading}</ChipLabel> : null}
      {options.map((o) => {
        const active = o.value === current;
        return (
          <Link
            key={o.label}
            href={o.href}
            aria-current={active ? "page" : undefined}
            className={cn(chipClass, active ? chipActiveClass : chipIdleClass)}
          >
            {active ? <Icon name="check" className="size-3.5" /> : null}
            {o.label}
          </Link>
        );
      })}
    </nav>
  );
}
