"use client";

import { useState, type ComponentProps, type ReactNode } from "react";
import { Icon } from "@/components/icons";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { ChartFormState } from "./chart-model";

/**
 * The small pieces the chart explorer is built from: compact icon buttons (the accessible name is the full sentence,
 * for example "Add ledger to Bank Accounts"; the icon is decoration), the inline panel a form opens in, and the message
 * under a row. Which controls a row shows, and what they do, is decided by `chart-tree.tsx`: these controls exist only
 * for people with `accounts.manage`, but hiding a button is convenience: every action re-checks the permission on the
 * server and in the database.
 */

const GLYPH = "size-4";

/** A pencil: edit. */
export function PencilIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={GLYPH}
      aria-hidden="true"
    >
      <path d="M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
      <path d="m15 5 4 4" />
    </svg>
  );
}

/** A folder with a plus: add a sub-group. */
export function FolderPlusIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={GLYPH}
      aria-hidden="true"
    >
      <path d="M12 10v6M9 13h6" />
      <path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />
    </svg>
  );
}

/** A circle with a bar: deactivate. */
export function BanIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={GLYPH}
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="10" />
      <path d="m4.9 4.9 14.2 14.2" />
    </svg>
  );
}

/**
 * The hint that appears above an icon button on hover and keyboard focus. It is drawn by the browser from the
 * button's own `aria-label` (a pseudo-element: no extra DOM, never in the way of a click, no inline style), and it is
 * right-aligned to the button so it can never push the page wider.
 */
const HINT =
  "relative after:pointer-events-none after:absolute after:right-0 after:bottom-full after:z-20 after:mb-1 after:rounded-md after:bg-foreground after:px-2 after:py-1 after:text-xs after:font-medium after:whitespace-nowrap after:text-background after:opacity-0 after:transition-opacity after:duration-150 after:content-[attr(aria-label)] hover:after:opacity-100 hover:after:delay-300 focus-visible:after:opacity-100";

/** A compact ghost icon button. `label` is its accessible name. */
export function IconAction({
  label,
  className,
  children,
  ...props
}: Omit<ComponentProps<typeof Button>, "aria-label" | "variant" | "size"> & { label: string }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={label}
      className={cn(HINT, "text-muted-foreground hover:text-foreground size-9 sm:size-8", className)}
      {...props}
    >
      {children}
    </Button>
  );
}

/** Deactivate / Re-activate: a form of one icon button (its action is the row's `useActionState` dispatcher). */
export function ActiveToggle({
  action,
  id,
  isActive,
  name,
}: {
  action: (formData: FormData) => void;
  id: string;
  isActive: boolean;
  name: string;
}) {
  const verb = isActive ? "Deactivate" : "Re-activate";
  return (
    <form action={action} className="contents">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="active" value={String(!isActive)} />
      <IconAction type="submit" label={`${verb} ${name}`}>
        {isActive ? <BanIcon /> : <Icon name="undo" className={GLYPH} />}
      </IconAction>
    </form>
  );
}

/**
 * Holds a row's action buttons. With a mouse they appear when the row is hovered or has keyboard focus (or while one of
 * its forms is open); on a touch screen, where there is no hover, they are always shown.
 */
export function ActionCluster({ pinned, children }: { pinned: boolean; children: ReactNode }) {
  return (
    <div
      data-pinned={pinned}
      className="flex items-center justify-end gap-0.5 transition-opacity duration-150 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-focus-within/row:opacity-100 [@media(hover:hover)]:group-hover/row:opacity-100 [@media(hover:hover)]:data-[pinned=true]:opacity-100"
    >
      {children}
    </div>
  );
}

/** The open form of a row: a labelled group of controls with a short title, on a tinted surface. */
export function Panel({
  id,
  label,
  children,
  className,
}: {
  id: string;
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      id={id}
      role="group"
      aria-label={label}
      className={cn("bg-muted/40 space-y-3 rounded-lg border p-3 sm:p-4", className)}
    >
      <p aria-hidden="true" className="text-[13px] font-semibold">
        {label}
      </p>
      {children}
    </div>
  );
}

/**
 * The result of a row's Deactivate / Re-activate. A refusal is shown under the row (and can be dismissed); a success is
 * announced to a screen reader and is otherwise visible in the row itself (the Inactive badge, the Re-activate button).
 */
export function RowMessage({ state }: { state: ChartFormState }) {
  const [dismissed, setDismissed] = useState<ChartFormState | null>(null);
  const showError = state.error && dismissed !== state;
  return (
    <>
      {state.message ? (
        <p role="status" className="sr-only">
          {state.message}
        </p>
      ) : null}
      {showError ? (
        <div className="px-2 pb-2 sm:px-3">
          <Alert variant="error" role="alert" className="flex items-start gap-2 px-3 py-2 text-[13px]">
            <Icon name="alert" className="text-destructive mt-0.5 size-4 shrink-0" />
            <span className="min-w-0 flex-1">{state.error}</span>
            <button
              type="button"
              aria-label="Dismiss message"
              onClick={() => setDismissed(state)}
              className="text-muted-foreground hover:text-foreground focus-visible:ring-ring -m-1 rounded-sm p-1 outline-none focus-visible:ring-2"
            >
              <Icon name="x" className="size-4" />
            </button>
          </Alert>
        </div>
      ) : null}
    </>
  );
}
