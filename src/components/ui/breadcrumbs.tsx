import Link from "next/link";
import { Fragment } from "react";
import { Icon } from "@/components/icons";
import { cn } from "@/lib/utils";

export interface Crumb {
  label: string;
  /** Omit on the last (current) item. */
  href?: string;
}

/**
 * Breadcrumb trail ("Company › Section › Detail"). The last item is the current page: plain text with
 * `aria-current="page"`. The separators are decorative. Long names truncate instead of widening the page.
 */
export function Breadcrumbs({ items, className }: { items: readonly Crumb[]; className?: string }) {
  if (items.length === 0) return null;
  return (
    <nav aria-label="Breadcrumb" className={cn("min-w-0", className)}>
      <ol className="text-muted-foreground flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[13px]">
        {items.map((item, index) => {
          const last = index === items.length - 1;
          return (
            <Fragment key={`${index}:${item.label}`}>
              <li className="flex min-w-0 items-center">
                {last || !item.href ? (
                  <span aria-current={last ? "page" : undefined} className="text-foreground max-w-[16rem] truncate font-medium">
                    {item.label}
                  </span>
                ) : (
                  <Link
                    href={item.href}
                    className="hover:text-foreground focus-visible:ring-ring max-w-[16rem] truncate rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2"
                  >
                    {item.label}
                  </Link>
                )}
              </li>
              {last ? null : (
                <li aria-hidden="true" className="flex items-center">
                  <Icon name="chevron-right" className="size-3.5 opacity-60" />
                </li>
              )}
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}
