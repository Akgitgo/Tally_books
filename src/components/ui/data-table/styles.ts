import type { Breakpoint } from "./types";

/**
 * Class strings shared by the data-table pieces, so a table, a toolbar and a pagination bar always look like one
 * product. Tailwind needs every class spelled out in full (no string building), hence the lookup tables.
 */

/** The scroll container: a bordered panel that scrolls inside itself (never the page) and sticks the header. */
export const scrollClass =
  "bg-card relative max-h-[min(75dvh,56rem)] overflow-auto rounded-lg border outline-none focus-visible:ring-2 focus-visible:ring-ring";

export const tableClass = "w-full border-separate border-spacing-0 text-left text-[13px]";

export const headCellClass =
  "bg-muted text-muted-foreground sticky top-0 z-10 h-9 border-b px-2 text-xs font-medium whitespace-nowrap first:pl-3 last:pr-3 sm:px-3 sm:first:pl-4 sm:last:pr-4";

export const cellClass = "h-10 border-b px-2 align-middle first:pl-3 last:pr-3 sm:px-3 sm:first:pl-4 sm:last:pr-4";

/** The last row needs no bottom rule: the panel already has a border. */
export const bodyClass = "[&>tr:last-child>td]:border-b-0 [&>tr:last-child>th]:border-b-0";

export const rowClass = "transition-colors hover:bg-muted/50";

/** Rows that carry a "stretched" link: the whole row is the click target and lights up with the keyboard focus. */
export const interactiveRowClass = "relative has-[a:focus-visible]:bg-accent";

export const stretchedLinkClass =
  "text-primary rounded-sm font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring after:absolute after:inset-0 after:content-['']";

export const alignClass = { left: "text-left", right: "text-right", center: "text-center" } as const;

export const justifyClass = { left: "justify-start", right: "justify-end", center: "justify-center" } as const;

export const hideBelowClass: Record<Breakpoint, string> = {
  sm: "hidden sm:table-cell",
  md: "hidden md:table-cell",
  lg: "hidden lg:table-cell",
  xl: "hidden xl:table-cell",
};

/**
 * A group of chips: ONE scrolling line on a phone (a group of nine would take four lines of 44px buttons), a wrapping
 * block from `sm` up. The vertical padding is room for the focus ring, which an overflow container would clip.
 */
export const chipGroupClass =
  "-my-1 flex w-full items-center gap-1.5 overflow-x-auto py-1 sm:w-auto sm:max-w-full sm:flex-wrap sm:overflow-visible";

export const chipClass =
  "ring-ring inline-flex h-11 shrink-0 items-center gap-1 rounded-md border px-3 text-[13px] leading-5 font-medium whitespace-nowrap outline-none transition-colors focus-visible:ring-2 sm:h-8 sm:px-2.5";
export const chipActiveClass = "border-primary/40 bg-accent text-accent-foreground";
export const chipIdleClass = "border-border bg-card text-foreground hover:bg-muted";

/** A text input or select that sits in a toolbar: 44px on a phone, 36px from `sm` up. */
export const toolbarControlClass =
  "border-input bg-card text-foreground placeholder:text-muted-foreground block h-11 w-full rounded-lg border px-3 text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 sm:h-9";
