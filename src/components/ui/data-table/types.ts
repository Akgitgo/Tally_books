import type { ReactNode } from "react";
import type { SortType } from "./logic";

export type Align = "left" | "right" | "center";
/** The width from which a column is shown (below it the column is hidden; the page never scrolls sideways). */
export type Breakpoint = "sm" | "md" | "lg" | "xl";

/**
 * One column. `numeric` right-aligns the cell with tabular figures (amounts, quantities) and makes a decimal sort the
 * default; amounts are decimal STRINGS and are compared with the `Money` type, never as JavaScript numbers.
 */
export interface Column<Row> {
  id: string;
  /** Visible header text; it is also the accessible name of the column. */
  header: string;
  cell: (row: Row) => ReactNode;
  /** Plain text of the cell: what is sorted and (unless the table says otherwise) searched. */
  value?: (row: Row) => string | null | undefined;
  align?: Align;
  numeric?: boolean;
  sortable?: boolean;
  sortType?: SortType;
  hideBelow?: Breakpoint;
  className?: string;
  headerClassName?: string;
}

export function columnAlign<Row>(column: Column<Row>): Align {
  return column.align ?? (column.numeric ? "right" : "left");
}

export function columnSortType<Row>(column: Column<Row>): SortType {
  return column.sortType ?? (column.numeric ? "decimal" : "text");
}
