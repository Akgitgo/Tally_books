"use client";

import { useMemo, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { filterRows, nextSort, normalizeSearch, pageRange, sortRows, type SortState } from "./logic";
import { PaginationBar } from "./pagination";
import { SearchBox } from "./search-box";
import { DataTableView, TableEmpty, TableSkeleton } from "./table-view";
import { Toolbar } from "./toolbar";
import { columnSortType, type Column } from "./types";

export interface DataTableProps<Row> {
  columns: readonly Column<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  /** The table's accessible name (a visually hidden caption); a function can describe the current sort. */
  caption: string | ((sort: SortState | null) => string);
  /** What the rows are called, in the plural ("members"): used in "Showing 3 of 12 members". */
  noun?: string;
  /** Turns on the search box; this is its accessible name ("Search members"). */
  searchLabel?: string;
  searchPlaceholder?: string;
  /** The text a row is searched by. Default: the `value` of every column joined together. */
  searchText?: (row: Row) => string;
  /** Filters for the toolbar (chips, selects) next to the search box. They are the caller's state. */
  filters?: ReactNode;
  /** Buttons at the right end of the toolbar. */
  toolbarActions?: ReactNode;
  initialSort?: SortState | null;
  /** Rows per page; leave out to show every row. */
  pageSize?: number;
  /** The last column of per-row controls. */
  actions?: (row: Row) => ReactNode;
  actionsHeader?: string;
  /** Replaces the default "no rows" message when the table has no rows at all. */
  empty?: ReactNode;
  loading?: boolean;
  zebra?: boolean;
  rowClassName?: (row: Row) => string | undefined;
}

/**
 * A client-side table for SMALL lists (members, audit events): search, sort and paging happen in the browser over
 * the rows it was given. Large lists page and sort on the server instead (see `DataTableView` with `sortHref` and
 * `PaginationBar` with `hrefFor`: the URL holds the state).
 *
 * Search, sort and page are plain state; amounts are compared as decimal strings with `Money` (never a JS number).
 */
export function DataTable<Row>({
  columns,
  rows,
  rowKey,
  caption,
  noun = "rows",
  searchLabel,
  searchPlaceholder,
  searchText,
  filters,
  toolbarActions,
  initialSort = null,
  pageSize,
  actions,
  actionsHeader,
  empty,
  loading = false,
  zebra,
  rowClassName,
}: DataTableProps<Row>) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortState | null>(initialSort);
  const [page, setPage] = useState(1);

  const text = useMemo(
    () => searchText ?? ((row: Row) => columns.map((c) => c.value?.(row) ?? "").join(" ")),
    [searchText, columns],
  );
  const searching = normalizeSearch(query) !== "";

  const visible = useMemo(() => {
    const found = filterRows(rows, query, text);
    const column = sort ? columns.find((c) => c.id === sort.key) : undefined;
    const spec =
      sort && column?.value
        ? { value: column.value, type: columnSortType(column), dir: sort.dir }
        : null;
    return sortRows(found, spec);
  }, [rows, query, text, sort, columns]);

  const range = pageRange(visible.length, page, pageSize ?? Math.max(visible.length, 1));
  const shown = pageSize ? visible.slice(range.offset, range.offset + pageSize) : visible;

  const hasToolbar = Boolean(searchLabel || filters || toolbarActions);
  const noMatch = searching && rows.length > 0 && visible.length === 0;

  if (loading) return <TableSkeleton columns={columns.length + (actions ? 1 : 0)} />;

  return (
    <div className="space-y-3">
      {hasToolbar ? (
        <Toolbar
          search={
            searchLabel ? (
              <SearchBox
                label={searchLabel}
                placeholder={searchPlaceholder}
                value={query}
                onChange={(value) => {
                  setQuery(value);
                  setPage(1);
                }}
              />
            ) : undefined
          }
          filters={filters}
          actions={toolbarActions}
        />
      ) : null}

      <DataTableView
        columns={columns}
        rows={shown}
        rowKey={rowKey}
        caption={typeof caption === "function" ? caption(sort) : caption}
        sort={sort}
        onSort={(id) => {
          setSort((current) => nextSort(current, id));
          setPage(1);
        }}
        actions={actions}
        actionsHeader={actionsHeader}
        zebra={zebra}
        rowClassName={rowClassName}
        empty={
          noMatch ? (
            <TableEmpty
              title={`No ${noun} match your search.`}
              action={
                <Button type="button" variant="outline" size="sm" onClick={() => setQuery("")}>
                  Clear search
                </Button>
              }
            >
              Check the spelling, or search for fewer words.
            </TableEmpty>
          ) : (
            (empty ?? <TableEmpty title={`No ${noun} yet.`} />)
          )
        }
      />

      {rows.length > 0 ? (
        <PaginationBar
          range={range}
          noun={noun}
          onPageChange={setPage}
          extra={searching && visible.length !== rows.length ? `(filtered from ${rows.length})` : undefined}
        />
      ) : null}
    </div>
  );
}
