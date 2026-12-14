import Link from "next/link";
import type { ReactNode } from "react";
import { Icon } from "@/components/icons";
import { cn } from "@/lib/utils";
import { describeRange, pageWindow, type PageRange } from "./logic";

const itemClass =
  "ring-ring inline-flex h-11 min-w-11 items-center justify-center gap-1 rounded-md border px-2.5 text-[13px] font-medium outline-none transition-colors focus-visible:ring-2 sm:h-8 sm:min-w-8";
const idleClass = "border-border bg-card text-foreground hover:bg-muted";
const currentClass = "border-primary bg-primary text-primary-foreground";
const disabledClass = "border-border bg-card text-muted-foreground opacity-50";

interface PaginationProps {
  page: number;
  pageCount: number;
  /** Server lists: each page is a link (`?page=`), so paging works without JavaScript and can be bookmarked. */
  hrefFor?: (page: number) => string;
  /** Client lists: each page is a button. */
  onPageChange?: (page: number) => void;
  label?: string;
}

/** Previous / page numbers / next. From `sm` up the numbers show; on a phone it is "Previous, Page 2 of 9, Next". */
export function Pagination({ page, pageCount, hrefFor, onPageChange, label = "Pagination" }: PaginationProps) {
  if (pageCount <= 1) return null;

  function item(target: number, className: string, children: ReactNode, props: { ariaLabel?: string; current?: boolean; hidden?: boolean }) {
    const classes = cn(itemClass, className, props.hidden && "hidden sm:inline-flex");
    if (hrefFor) {
      return (
        <Link
          href={hrefFor(target)}
          aria-label={props.ariaLabel}
          aria-current={props.current ? "page" : undefined}
          className={classes}
        >
          {children}
        </Link>
      );
    }
    return (
      <button
        type="button"
        aria-label={props.ariaLabel}
        aria-current={props.current ? "page" : undefined}
        className={classes}
        onClick={() => onPageChange?.(target)}
      >
        {children}
      </button>
    );
  }

  const previous =
    page > 1 ? (
      item(page - 1, idleClass, (
        <>
          <Icon name="chevron-left" className="size-3.5" />
          Previous
        </>
      ), { ariaLabel: "Previous page" })
    ) : (
      <span aria-disabled="true" className={cn(itemClass, disabledClass)}>
        <Icon name="chevron-left" className="size-3.5" />
        Previous
      </span>
    );
  const next =
    page < pageCount ? (
      item(page + 1, idleClass, (
        <>
          Next
          <Icon name="chevron-right" className="size-3.5" />
        </>
      ), { ariaLabel: "Next page" })
    ) : (
      <span aria-disabled="true" className={cn(itemClass, disabledClass)}>
        Next
        <Icon name="chevron-right" className="size-3.5" />
      </span>
    );

  return (
    <nav aria-label={label}>
      <ul className="flex items-center gap-1">
        <li>{previous}</li>
        {pageWindow(page, pageCount).map((entry, index) =>
          entry === "gap" ? (
            <li key={`gap-${index}`} aria-hidden="true" className="text-muted-foreground hidden px-1 text-[13px] sm:block">
              …
            </li>
          ) : (
            <li key={entry} className="hidden sm:block">
              {item(entry, entry === page ? currentClass : idleClass, entry, {
                ariaLabel: `Page ${entry}`,
                current: entry === page,
              })}
            </li>
          ),
        )}
        <li className="text-muted-foreground px-2 text-[13px] sm:hidden">
          Page {page} of {pageCount}
        </li>
        <li>{next}</li>
      </ul>
    </nav>
  );
}

/** "Showing 26-50 of 312" on the left, the page links on the right; the count is announced politely when it changes. */
export function PaginationBar({
  range,
  noun = "rows",
  hrefFor,
  onPageChange,
  extra,
}: {
  range: PageRange;
  noun?: string;
  hrefFor?: (page: number) => string;
  onPageChange?: (page: number) => void;
  extra?: string;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <p aria-live="polite" className="text-muted-foreground text-[13px]">
        {describeRange(range, noun)}
        {extra ? <span> {extra}</span> : null}
      </p>
      <Pagination page={range.page} pageCount={range.pageCount} hrefFor={hrefFor} onPageChange={onPageChange} />
    </div>
  );
}
