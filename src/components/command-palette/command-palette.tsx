"use client";

import { useRouter } from "next/navigation";
import { Dialog } from "radix-ui";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { MAIN_ID, TRIGGER_SELECTOR } from "./constants";
import { Kbd } from "./kbd";
import { usePaletteActions, usePaletteState } from "./provider";
import { rankDestinations } from "./rank";
import { isPaletteShortcut } from "./shortcuts";
import type { Destination } from "./types";

function SearchIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

/**
 * The search field, the result list and the hints. Mounted fresh each time the dialog opens, so the query and the
 * highlighted row always start clean.
 */
function PaletteBody({
  destinations,
  onChoose,
}: {
  destinations: readonly Destination[];
  onChoose: (destination: Destination) => void;
}) {
  const [query, setQuery] = useState("");
  const [requestedIndex, setRequestedIndex] = useState(0);
  const listId = useId();

  const results = useMemo(() => rankDestinations(query, destinations), [query, destinations]);
  const count = results.length;
  const empty = count === 0;
  // The destinations can change while the palette is open: never point past the end of the list.
  const activeIndex = empty ? -1 : Math.min(requestedIndex, count - 1);
  const optionId = (index: number) => `${listId}-option-${index}`;
  const activeId = activeIndex >= 0 ? optionId(activeIndex) : undefined;

  // Keep the highlighted row visible when the list scrolls (it is a combobox: DOM focus stays in the field).
  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!empty) setRequestedIndex((activeIndex + 1) % count);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!empty) setRequestedIndex((activeIndex - 1 + count) % count);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const chosen = results[activeIndex];
      if (chosen) onChoose(chosen);
    }
  }

  return (
    <div className="flex flex-col">
      <div className="relative border-b">
        <SearchIcon className="text-muted-foreground pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2" />
        <input
          type="text"
          role="combobox"
          aria-label="Search destinations"
          aria-autocomplete="list"
          aria-expanded={!empty}
          aria-controls={`${listId}-list`}
          aria-activedescendant={activeId}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
          placeholder="Go to: type vouchers, trial balance, members…"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setRequestedIndex(0);
          }}
          onKeyDown={onKeyDown}
          className="text-foreground placeholder:text-muted-foreground focus-visible:ring-ring h-12 w-full rounded-t-xl bg-transparent pr-4 pl-11 text-base outline-none focus-visible:ring-2 focus-visible:ring-inset"
        />
      </div>

      {/* Hidden (not empty) while nothing matches: an empty listbox is not valid. */}
      <div
        id={`${listId}-list`}
        role="listbox"
        aria-label="Destinations"
        hidden={empty}
        className="max-h-[min(55vh,22rem)] overflow-y-auto overscroll-contain p-2"
      >
        {results.map((destination, index) => (
          <div
            key={destination.id}
            id={optionId(index)}
            role="option"
            aria-selected={index === activeIndex}
            // Keep the caret in the search field when a row is pressed; the click then chooses it.
            onMouseDown={(event) => event.preventDefault()}
            onMouseMove={() => {
              if (index !== activeIndex) setRequestedIndex(index);
            }}
            onClick={() => onChoose(destination)}
            className="text-foreground aria-selected:bg-accent aria-selected:text-accent-foreground aria-selected:shadow-[inset_3px_0_0_0_var(--primary)] flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm"
          >
            <span className="min-w-0 truncate font-medium">{destination.label}</span>
            <span className="text-muted-foreground shrink-0 text-xs">{destination.group}</span>
          </div>
        ))}
      </div>

      {/* One polite live region that always exists, so a change is announced: "No match", or how many results. */}
      <div
        role="status"
        aria-live="polite"
        className={empty ? "text-muted-foreground px-4 py-8 text-center text-sm" : "sr-only"}
      >
        {empty ? "No match" : `${count} ${count === 1 ? "destination" : "destinations"}`}
      </div>

      <div className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t px-4 py-2.5 text-xs">
        <span className="inline-flex items-center gap-1">
          <Kbd aria-label="Up arrow">↑</Kbd>
          <Kbd aria-label="Down arrow">↓</Kbd>
          <span className="ml-0.5">to move</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <Kbd>Enter</Kbd>
          <span className="ml-0.5">to open</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <Kbd>Esc</Kbd>
          <span className="ml-0.5">to close</span>
        </span>
        <span className="inline-flex items-center gap-1 sm:ml-auto">
          <Kbd>Ctrl</Kbd>+<Kbd>K</Kbd>
          <span className="mx-0.5">or</span>
          <Kbd>Alt</Kbd>+<Kbd>G</Kbd>
        </span>
      </div>
    </div>
  );
}

/**
 * The "Go to" command palette (Tally's Alt+G, plus Ctrl+K). Mount it once for signed-in users, inside
 * `CommandPaletteProvider`. It owns the global shortcuts and the modal dialog; the header button opens it through the
 * same provider.
 *
 * Both shortcuts carry a modifier, so they work from inside a text field without ever capturing plain typing.
 * Focus: moves into the search field on open and returns to whatever opened it on close (or to the page content
 * after a destination was chosen). Radix Dialog supplies the focus trap, Escape and outside-click handling; its
 * `Overlay` is deliberately NOT used, because that is the part which injects a `<style>` element (scroll lock) that
 * the production Content-Security-Policy would block.
 */
export function CommandPalette() {
  const router = useRouter();
  const { open, destinations } = usePaletteState();
  const { openPalette, closePalette, openerRef } = usePaletteActions();
  const chosenRef = useRef(false);

  useEffect(() => {
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (!isPaletteShortcut(event)) return;
      event.preventDefault(); // Ctrl+K would otherwise focus the browser's search box
      if (event.repeat) return;
      if (open) closePalette();
      else openPalette();
    }
    // Capture phase: the shortcut works even where a component stops key events from bubbling.
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [open, openPalette, closePalette]);

  function choose(destination: Destination) {
    chosenRef.current = true;
    router.push(destination.href);
    closePalette();
  }

  /** After a choice: the page content. Otherwise back to whatever opened the palette. */
  function restoreFocus() {
    const chosen = chosenRef.current;
    chosenRef.current = false;
    if (chosen) {
      document.getElementById(MAIN_ID)?.focus({ preventScroll: true });
      return;
    }
    const opener = openerRef.current;
    // Nothing in particular was focused when it opened (the page itself): leave focus where the dialog left it.
    if (!opener || opener === document.body || opener === document.documentElement) return;
    // The opener was replaced in the meantime: fall back to the header button.
    const target = opener.isConnected ? opener : document.querySelector<HTMLElement>(TRIGGER_SELECTOR);
    target?.focus({ preventScroll: true });
  }

  return (
    <Dialog.Root open={open} onOpenChange={(next) => (next ? openPalette() : closePalette())}>
      <Dialog.Portal>
        <div
          aria-hidden="true"
          className="bg-foreground/40 fixed inset-0 z-50 motion-safe:animate-in motion-safe:fade-in-0"
        />
        <Dialog.Content
          aria-modal="true"
          onCloseAutoFocus={(event) => {
            event.preventDefault(); // we decide where focus goes (Radix would look for its own trigger)
            restoreFocus();
          }}
          className="bg-popover text-popover-foreground fixed inset-x-4 top-[8vh] z-50 mx-auto max-w-xl overflow-hidden rounded-xl border shadow-2xl outline-none sm:top-[12vh] motion-safe:animate-in motion-safe:fade-in-0 motion-safe:zoom-in-95"
        >
          <Dialog.Title className="sr-only">Go to</Dialog.Title>
          <Dialog.Description className="sr-only">
            Type to filter the destinations. Use the up and down arrow keys to choose one, Enter to open it and Escape
            to close.
          </Dialog.Description>
          <PaletteBody destinations={destinations} onChoose={choose} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
