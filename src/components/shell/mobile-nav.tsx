"use client";

import { usePathname } from "next/navigation";
import { Dialog } from "radix-ui";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "@/components/icons";
import { Tooltip } from "@/components/ui/tooltip";

/** The width from which the sidebar is shown instead of the drawer (Tailwind `lg`). */
const SIDEBAR_QUERY = "(min-width: 1024px)";

/**
 * The company menu on screens narrower than `lg`: a "Menu" button that opens the same navigation as the sidebar in an
 * off-canvas drawer. Radix Dialog supplies the focus trap (focus moves into the drawer on open and returns to the
 * Menu button on close), Escape, outside-click and the `aria-hidden` on the page behind. Like the "Go to" palette it
 * deliberately does NOT use `Dialog.Overlay` (that is the part which injects a `<style>` element, blocked by the
 * production Content-Security-Policy); the backdrop is a plain element and the page scroll is locked with a CSS rule
 * in globals.css. The drawer closes when the route changes (it is only "open" for the path it was opened on) and when
 * the screen grows to a width where the sidebar takes over.
 */
export function MobileNav({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const query = window.matchMedia(SIDEBAR_QUERY);
    const onChange = () => {
      if (query.matches) setOpenOn(null);
    };
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  return (
    <Dialog.Root open={open} onOpenChange={(next) => setOpenOn(next ? pathname : null)}>
      <Dialog.Trigger asChild>
        <button
          type="button"
          className="border-border bg-card text-foreground hover:bg-muted focus-visible:ring-ring inline-flex h-11 shrink-0 items-center gap-2 rounded-lg border px-3 text-sm font-medium shadow-xs transition-colors outline-none focus-visible:ring-2 sm:h-9 lg:hidden"
        >
          <Icon name="menu" className="size-4" />
          Menu
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <div
          aria-hidden="true"
          className="bg-foreground/40 fixed inset-0 z-50 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-150"
        />
        <Dialog.Content
          ref={contentRef}
          data-shell-drawer=""
          onOpenAutoFocus={(event) => {
            // Focus moves into the drawer itself (the screen reader announces "Menu, dialog"); Tab then reaches the close
            // button and the links. Landing on the close button would pop its tooltip open straight away.
            event.preventDefault();
            contentRef.current?.focus({ preventScroll: true });
          }}
          className="bg-card text-card-foreground fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col border-r shadow-lg outline-none motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-150"
        >
          <div className="flex h-12 shrink-0 items-center justify-between border-b pr-2 pl-4">
            <Dialog.Title className="text-sm font-semibold">Menu</Dialog.Title>
            <Dialog.Description className="sr-only">Company sections. Press Escape to close.</Dialog.Description>
            <Tooltip content="Close menu">
              <Dialog.Close
                aria-label="Close menu"
                className="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring grid size-11 place-items-center rounded-md transition-colors outline-none focus-visible:ring-2"
              >
                <Icon name="x" className="size-4" />
              </Dialog.Close>
            </Tooltip>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
