import type { ReactNode } from "react";
import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { toolbarControlClass } from "./styles";

/**
 * The pieces of a list that is filtered ON THE SERVER: a plain GET form, so the search, the date range and the
 * filters all end up in the URL (shareable, back-button friendly, no JavaScript needed). Whatever else the URL holds
 * (the other filters, the sort) is carried along as hidden fields; the page number is dropped on purpose, because a
 * new search starts at page 1.
 */
export function FilterForm({
  action,
  label,
  hidden = {},
  children,
  className,
}: {
  action: string;
  /** The accessible name of the search landmark. */
  label: string;
  hidden?: Record<string, string | null | undefined>;
  children: ReactNode;
  className?: string;
}) {
  return (
    <form
      action={action}
      method="get"
      role="search"
      aria-label={label}
      className={cn("flex flex-wrap items-end gap-x-3 gap-y-2.5", className)}
    >
      {Object.entries(hidden).map(([name, value]) => (value ? <input key={name} type="hidden" name={name} value={value} /> : null))}
      {children}
    </form>
  );
}

/** A search input (type="search") with a visually hidden label and a magnifier. Submits with Enter. */
export function SearchField({
  name = "q",
  label,
  defaultValue,
  placeholder,
  className,
}: {
  name?: string;
  label: string;
  defaultValue?: string | null;
  placeholder?: string;
  className?: string;
}) {
  const id = `search-${name}`;
  return (
    <div className={cn("relative w-full sm:w-72", className)}>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <Icon
        name="search"
        className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
      />
      <input
        id={id}
        name={name}
        type="search"
        defaultValue={defaultValue ?? ""}
        placeholder={placeholder}
        maxLength={100}
        autoComplete="off"
        spellCheck={false}
        className={cn(toolbarControlClass, "pl-9")}
      />
    </div>
  );
}

/** A labelled date input (YYYY-MM-DD in the URL, the browser's date picker on screen). */
export function DateField({
  name,
  label,
  defaultValue,
  className,
}: {
  name: string;
  label: string;
  defaultValue?: string | null;
  className?: string;
}) {
  const id = `date-${name}`;
  return (
    <div className={cn("min-w-0 flex-1 space-y-1 sm:w-40 sm:flex-none", className)}>
      <label htmlFor={id} className="text-muted-foreground block text-xs font-medium">
        {label}
      </label>
      <input
        id={id}
        name={name}
        type="date"
        defaultValue={defaultValue ?? ""}
        min="2000-01-01"
        max="2100-12-31"
        className={cn(toolbarControlClass, "tabular-nums")}
      />
    </div>
  );
}

/** The submit button of a `FilterForm`. */
export function ApplyButton({ children = "Apply" }: { children?: ReactNode }) {
  return (
    <Button type="submit" variant="outline" className="h-11 w-full sm:h-9 sm:w-auto">
      {children}
    </Button>
  );
}
