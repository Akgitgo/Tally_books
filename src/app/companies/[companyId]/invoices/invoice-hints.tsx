"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { Keys } from "../vouchers/kbd";

const SHORTCUTS: { keys: string[]; text: string; post?: boolean }[] = [
  { keys: ["Enter"], text: "Next cell. In the ledger list it picks the highlighted ledger (↑ ↓ move, Esc closes)." },
  {
    keys: ["Enter"],
    text: "In the ledger cell of a line: go to the next line, or add a new line from the last one (unless it is empty).",
  },
  { keys: ["Shift", "Tab"], text: "Previous cell." },
  { keys: ["↑"], text: "Same cell in the line above (description, quantity and rate). ↓ goes below." },
  { keys: ["Alt", "L"], text: "Add a line." },
  { keys: ["Alt", "Backspace"], text: "Remove this line (Alt+Delete works too)." },
  { keys: ["Ctrl", "Enter"], text: "Save draft." },
  { keys: ["Ctrl", "Shift", "Enter"], text: "Save and post.", post: true },
  { keys: ["Esc"], text: "Close the ledger or party list." },
];

/**
 * The shortcuts, compactly: the few that matter most are always in view under the lines; "Shortcuts" opens the complete
 * list. A disclosure, not a modal: Escape or a click elsewhere closes it and the focus returns to its button.
 */
export function InvoiceShortcutsHint({ canPost }: { canPost: boolean }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (event.target instanceof Node && !wrapRef.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      <ul
        aria-label="Most used shortcuts"
        className="text-muted-foreground hidden flex-wrap items-center gap-x-4 gap-y-1 text-xs @2xl:flex"
      >
        <li className="flex items-center gap-1.5">
          <Keys keys={["Enter"]} /> next cell
        </li>
        <li className="flex items-center gap-1.5">
          <Keys keys={["Alt", "L"]} /> add line
        </li>
        <li className="flex items-center gap-1.5">
          <Keys keys={["Ctrl", "Enter"]} /> save draft
        </li>
      </ul>
      <div
        ref={wrapRef}
        className="relative ml-auto hidden @2xl:block"
        onKeyDown={(event) => {
          if (event.key === "Escape" && open) {
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
            buttonRef.current?.focus();
          }
        }}
      >
        <button
          ref={buttonRef}
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((v) => !v)}
          className="text-muted-foreground hover:text-foreground hover:bg-muted focus-visible:ring-ring aria-expanded:bg-muted aria-expanded:text-foreground inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium outline-none focus-visible:ring-2"
        >
          <Icon name="keyboard" className="size-3.5" />
          Shortcuts
        </button>
        {open ? (
          <div
            id={panelId}
            role="group"
            aria-label="Keyboard shortcuts"
            className="bg-popover text-popover-foreground absolute right-0 bottom-full z-30 mb-2 w-[min(26rem,calc(100vw-2rem))] rounded-lg border p-3 shadow-md"
          >
            <p className="mb-2 text-xs font-semibold">Keyboard shortcuts</p>
            <dl className="space-y-1.5">
              {SHORTCUTS.filter((s) => canPost || !s.post).map((s) => (
                <div key={s.text} className="grid grid-cols-[9.5rem_minmax(0,1fr)] items-baseline gap-3">
                  <dt>
                    <Keys keys={s.keys} />
                  </dt>
                  <dd className="text-muted-foreground text-xs">{s.text}</dd>
                </div>
              ))}
            </dl>
          </div>
        ) : null}
      </div>
    </div>
  );
}
