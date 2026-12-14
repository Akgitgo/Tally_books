import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { Icon } from "@/components/icons";
import { cn } from "@/lib/utils";
import { ariaSortFor, type SortState } from "./logic";
import {
  alignClass,
  bodyClass,
  cellClass,
  headCellClass,
  hideBelowClass,
  interactiveRowClass,
  justifyClass,
  rowClass,
  scrollClass,
  stretchedLinkClass,
  tableClass,
} from "./styles";
import { columnAlign, type Column } from "./types";

/* ---------------------------------------------------------------------------------------------------------------
   Low-level pieces. They hold no state and no client code, so a server page can build any custom table from them
   (the roles matrix does) and the interactive `DataTable` is built from the very same parts.
   --------------------------------------------------------------------------------------------------------------- */

/**
 * The scroll container. It is focusable (WCAG 2.1.1: a scrollable region must be reachable by keyboard) and named,
 * and it keeps a wide table inside itself so the PAGE never scrolls sideways (the header stays put while it scrolls).
 */
export function TableScroll({ className, label, ...props }: ComponentProps<"div"> & { label: string }) {
  return <div role="region" aria-label={label} tabIndex={0} className={cn(scrollClass, className)} {...props} />;
}

export function Grid({ className, ...props }: ComponentProps<"table">) {
  return <table className={cn(tableClass, className)} {...props} />;
}

export function GridHead(props: ComponentProps<"thead">) {
  return <thead {...props} />;
}

export function GridBody({ className, ...props }: ComponentProps<"tbody">) {
  return <tbody className={cn(bodyClass, className)} {...props} />;
}

export function GridRow({ className, ...props }: ComponentProps<"tr">) {
  return <tr className={cn(rowClass, className)} {...props} />;
}

export function GridTh({ className, scope = "col", ...props }: ComponentProps<"th">) {
  return <th scope={scope} className={cn(headCellClass, className)} {...props} />;
}

export function GridTd({ className, ...props }: ComponentProps<"td">) {
  return <td className={cn(cellClass, className)} {...props} />;
}

/**
 * The link of a clickable row. The row (`interactive`) is positioned, so the link's invisible overlay covers the whole
 * row: one real, keyboard-focusable, screen-reader-named link, and a click anywhere on the row follows it.
 */
export function RowLink({ className, ...props }: ComponentProps<typeof Link>) {
  return <Link className={cn(stretchedLinkClass, className)} {...props} />;
}

/** An empty state that lives inside the table, under the header (the columns stay visible). */
export function TableEmpty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-1.5 px-4 py-10 text-center">
      <p className="text-sm font-semibold">{title}</p>
      {children ? <div className="text-muted-foreground max-w-md text-[13px]">{children}</div> : null}
      {action ? <div className="pt-2">{action}</div> : null}
    </div>
  );
}

const SKELETON_WIDTHS = ["w-20", "w-28", "w-16", "w-40", "w-24", "w-32"] as const;

/**
 * A placeholder for a table that is still loading. A subtle pulse only (and none for people who asked for less
 * motion); it is hidden from assistive technology except for one polite "Loading" note.
 */
export function TableSkeleton({ columns = 5, rows = 6 }: { columns?: number; rows?: number }) {
  return (
    <div aria-busy="true" className="bg-card overflow-hidden rounded-lg border">
      <span className="sr-only">Loading</span>
      <div aria-hidden="true" className="divide-y">
        <div className="bg-muted flex h-9 items-center gap-6 px-4">
          {Array.from({ length: columns }, (_, c) => (
            <span key={c} className="bg-border h-2.5 w-14 rounded-full motion-safe:animate-pulse" />
          ))}
        </div>
        {Array.from({ length: rows }, (_, r) => (
          <div key={r} className="flex h-10 items-center gap-6 px-4">
            {Array.from({ length: columns }, (_, c) => (
              <span
                key={c}
                className={cn(
                  "bg-muted h-3 rounded-full motion-safe:animate-pulse",
                  SKELETON_WIDTHS[(r + c * 2) % SKELETON_WIDTHS.length],
                )}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------------------------------------------------
   The column-driven table (state-free). Used directly by server pages (sorting by links) and, with state, by the
   interactive `DataTable`.
   --------------------------------------------------------------------------------------------------------------- */

export interface DataTableViewProps<Row> {
  columns: readonly Column<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  /** The table's accessible name (visually hidden caption). */
  caption: string;
  /** The current sort, for `aria-sort` and the arrow in the header. */
  sort?: SortState | null;
  /** A sortable header is a button that calls this (client tables)... */
  onSort?: (columnId: string) => void;
  /** ...or a link to this address (server tables: the URL holds the sort). */
  sortHref?: (columnId: string) => string;
  /** A last column of row actions (buttons, selects). Its header is visible text unless `actionsHeaderHidden`. */
  actions?: (row: Row) => ReactNode;
  actionsHeader?: string;
  actionsHeaderHidden?: boolean;
  /** Shown in the body when there are no rows (the header stays). */
  empty?: ReactNode;
  zebra?: boolean;
  /** Rows carry a stretched `RowLink`: they get a pointer, hover and focus highlight. */
  interactiveRows?: boolean;
  rowClassName?: (row: Row) => string | undefined;
  className?: string;
}

function SortControl<Row>({
  column,
  sort,
  onSort,
  sortHref,
}: {
  column: Column<Row>;
  sort: SortState | null | undefined;
  onSort?: (id: string) => void;
  sortHref?: (id: string) => string;
}) {
  const state = ariaSortFor(sort ?? null, column.id);
  const align = columnAlign(column);
  const className = cn(
    "hover:text-foreground focus-visible:ring-ring -mx-1.5 inline-flex min-h-7 items-center gap-1 rounded px-1.5 text-xs font-medium whitespace-nowrap outline-none focus-visible:ring-2",
    justifyClass[align],
    state !== "none" && "text-foreground",
  );
  const content = (
    <>
      {column.header}
      <Icon
        name={state === "ascending" ? "arrow-up" : state === "descending" ? "arrow-down" : "chevrons-up-down"}
        className={cn("size-3.5 shrink-0", state === "none" && "opacity-50")}
      />
    </>
  );
  if (sortHref) {
    return (
      <Link href={sortHref(column.id)} className={className}>
        {content}
      </Link>
    );
  }
  return (
    <button type="button" className={className} onClick={() => onSort?.(column.id)}>
      {content}
    </button>
  );
}

export function DataTableView<Row>({
  columns,
  rows,
  rowKey,
  caption,
  sort,
  onSort,
  sortHref,
  actions,
  actionsHeader = "Actions",
  actionsHeaderHidden = false,
  empty,
  zebra = false,
  interactiveRows = false,
  rowClassName,
  className,
}: DataTableViewProps<Row>) {
  const span = columns.length + (actions ? 1 : 0);
  return (
    <TableScroll label={caption} className={className}>
      <Grid className="min-w-max">
        <caption className="sr-only">{caption}</caption>
        <GridHead>
          <tr>
            {columns.map((column) => {
              const align = columnAlign(column);
              const sortable = column.sortable && (onSort || sortHref);
              return (
                <GridTh
                  key={column.id}
                  aria-sort={column.sortable ? ariaSortFor(sort ?? null, column.id) : undefined}
                  className={cn(
                    alignClass[align],
                    column.hideBelow && hideBelowClass[column.hideBelow],
                    column.headerClassName,
                  )}
                >
                  {sortable ? <SortControl column={column} sort={sort} onSort={onSort} sortHref={sortHref} /> : column.header}
                </GridTh>
              );
            })}
            {actions ? (
              <GridTh className="text-right">
                {actionsHeaderHidden ? <span className="sr-only">{actionsHeader}</span> : actionsHeader}
              </GridTh>
            ) : null}
          </tr>
        </GridHead>
        <GridBody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={span} className="p-0">
                {empty}
              </td>
            </tr>
          ) : (
            rows.map((row, index) => (
              <GridRow
                key={rowKey(row)}
                className={cn(
                  zebra && index % 2 === 1 && "bg-muted/30",
                  interactiveRows && interactiveRowClass,
                  rowClassName?.(row),
                )}
              >
                {columns.map((column) => {
                  const align = columnAlign(column);
                  return (
                    <GridTd
                      key={column.id}
                      className={cn(
                        alignClass[align],
                        column.numeric && "tabular-nums",
                        column.hideBelow && hideBelowClass[column.hideBelow],
                        column.className,
                      )}
                    >
                      {column.cell(row)}
                    </GridTd>
                  );
                })}
                {actions ? <GridTd className="text-right whitespace-nowrap">{actions(row)}</GridTd> : null}
              </GridRow>
            ))
          )}
        </GridBody>
      </Grid>
    </TableScroll>
  );
}
