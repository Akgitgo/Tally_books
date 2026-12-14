/**
 * Data-table primitives: one look for every list in the app.
 *
 *  - `DataTable`        client table with search, sort and paging in the browser (small lists).
 *  - `DataTableView`    the same table without state: a server page sorts by links (`sortHref`) and pages by URL.
 *  - `Toolbar`, `FilterChips` (links) / `ChipFilter` (buttons), `SearchBox` / `FilterForm` + `SearchField` + `DateField`.
 *  - `Pagination` / `PaginationBar`  link-based ("Showing 26-50 of 312") or button-based.
 *  - `TableScroll`, `Grid*`, `RowLink`, `TableEmpty`, `TableSkeleton`  the low-level parts, for a custom table.
 *  - the pure logic (sorting, filtering, page ranges, URLs) lives in `./logic` and is unit-tested.
 *
 * `DataTable`, `SearchBox` and `ChipFilter` are client components. Anything that receives column definitions with
 * render functions must itself be a client component (a server page cannot pass functions to a client component):
 * server pages use `DataTableView`, which keeps the render functions on the server.
 */
export { ChipFilter, type ChipFilterOption } from "./chip-filter";
export { DataTable, type DataTableProps } from "./data-table";
export { ApplyButton, DateField, FilterForm, SearchField } from "./fields";
export {
  ariaSortFor,
  buildHref,
  compareDecimalStrings,
  compareIsoDates,
  compareText,
  describeRange,
  filterRows,
  nextSort,
  normalizeSearch,
  pageRange,
  pageWindow,
  sortRows,
  wholeNumber,
  type CellValue,
  type PageItem,
  type PageRange,
  type SortDir,
  type SortSpec,
  type SortState,
  type SortType,
} from "./logic";
export { Pagination, PaginationBar } from "./pagination";
export { SearchBox } from "./search-box";
export { interactiveRowClass, stretchedLinkClass } from "./styles";
export {
  DataTableView,
  Grid,
  GridBody,
  GridHead,
  GridRow,
  GridTd,
  GridTh,
  RowLink,
  TableEmpty,
  TableScroll,
  TableSkeleton,
  type DataTableViewProps,
} from "./table-view";
export { ChipLabel, FilterChips, Toolbar, type ChipOption } from "./toolbar";
export { columnAlign, columnSortType, type Align, type Breakpoint, type Column } from "./types";
