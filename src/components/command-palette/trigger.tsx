"use client";

import { Kbd } from "./kbd";
import { usePaletteActions } from "./provider";

/**
 * The header button that opens the "Go to" palette. Its accessible name is "Go to" at every width: on a narrow
 * screen only the search icon shows, from `sm` up the visible label, and from `md` up the "Ctrl K" shortcut hint.
 */
export function CommandPaletteTrigger() {
  const { openPalette } = usePaletteActions();
  return (
    <button
      type="button"
      data-command-palette-trigger=""
      aria-label="Go to"
      aria-haspopup="dialog"
      aria-keyshortcuts="Control+K Alt+G"
      onClick={(event) => openPalette(event.currentTarget)}
      className="border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring inline-flex h-9 min-w-9 items-center justify-center gap-2 rounded-lg border px-2.5 text-sm shadow-xs transition-colors outline-none focus-visible:ring-2 sm:h-8 sm:min-w-0"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        className="size-4 shrink-0"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      <span aria-hidden="true" className="hidden sm:inline">
        Go to…
      </span>
      <Kbd aria-hidden="true" className="hidden md:inline-flex">
        Ctrl K
      </Kbd>
    </button>
  );
}
