"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { cn } from "@/lib/utils";
import { searchLedgers } from "../vouchers/entry-model";
import { CELL_INPUT } from "../vouchers/ledger-picker";
import type { PartyChoice } from "./invoice-model";

/** About the height of the list (`max-h-72` plus its border and margin). */
const LIST_HEIGHT = 300;

/**
 * A party picker with typeahead (the ARIA 1.2 combobox pattern with a list of options), the same behaviour as the
 * ledger picker of the voucher grid with the words of a party: type to filter by name, code or kind; ArrowDown / ArrowUp
 * move, Enter (or Tab) picks the highlighted party, Escape closes the list. The choice is the party's id; what is typed
 * is only a search, so a name that matches no party can never be saved by accident.
 */
export function PartyPicker({
  id,
  options,
  value,
  fallbackLabel,
  noun,
  invalid,
  describedBy,
  onSelect,
  onPicked,
}: {
  id: string;
  options: readonly PartyChoice[];
  /** The chosen party's id, or "". */
  value: string;
  /** Name to show when `value` is not among `options` (a party deactivated after the draft was saved). */
  fallbackLabel: string;
  /** "customer" or "supplier": used in the empty-list wording. */
  noun: string;
  invalid: boolean;
  describedBy?: string;
  onSelect: (partyId: string) => void;
  /** Called after a party was picked from the list, so the form can move on to the next field. */
  onPicked: () => void;
}) {
  const listId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const selected = options.find((o) => o.id === value);
  const labelOf = (o: PartyChoice | undefined) => (o ? o.name : value ? fallbackLabel : "");
  const [text, setText] = useState(labelOf(selected));
  const [open, setOpen] = useState(false);
  const [upwards, setUpwards] = useState(false);
  const [active, setActive] = useState(-1);

  const query = selected && text === selected.name ? "" : text;
  const results = searchLedgers(options, query);
  const current = active >= 0 ? results[Math.min(active, results.length - 1)] : undefined;
  const optionId = (partyId: string) => `${listId}-${partyId}`;
  const notInList = value !== "" && !selected;
  const currentId = open && current ? current.id : null;

  useEffect(() => {
    if (!currentId) return;
    document.getElementById(`${listId}-${currentId}`)?.scrollIntoView({ block: "nearest" });
  }, [currentId, listId]);

  function placeList() {
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect) return;
    const below = window.innerHeight - rect.bottom;
    setUpwards(below < LIST_HEIGHT && rect.top > below);
  }

  function openList() {
    placeList();
    setActive(query === "" ? results.findIndex((o) => o.id === value) : 0);
    setOpen(true);
  }

  function choose(option: PartyChoice) {
    setText(option.name);
    setOpen(false);
    onSelect(option.id);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      if (!open) openList();
      else setActive((i) => Math.min(i + 1, Math.max(results.length - 1, 0)));
    } else if (event.key === "ArrowUp") {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      if (open) setActive((i) => Math.max(i - 1, 0));
    } else if (event.key === "Escape") {
      if (open) {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
      }
    } else if (event.key === "Enter" && !event.ctrlKey && !event.metaKey && open && current) {
      event.preventDefault();
      choose(current);
      onPicked();
    } else if (event.key === "Tab" && open && current && value !== current.id && query.trim() !== "") {
      choose(current);
    }
  }

  return (
    <div ref={wrapRef} className="relative">
      <input
        id={id}
        data-cell="party"
        role="combobox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-autocomplete="list"
        aria-activedescendant={open && current ? optionId(current.id) : undefined}
        aria-invalid={invalid || notInList || (value === "" && text.trim() !== "" && !open) ? true : undefined}
        aria-describedby={describedBy}
        autoComplete="off"
        spellCheck={false}
        value={text}
        title={selected ? `${selected.name}: ${selected.path}` : undefined}
        placeholder={`Type to find a ${noun}`}
        className={cn(CELL_INPUT, "@2xl:rounded-lg @2xl:border @2xl:bg-card @2xl:px-3 @2xl:text-sm")}
        onChange={(event) => {
          setText(event.target.value);
          if (!open) placeList();
          setOpen(true);
          setActive(0);
          if (value !== "") onSelect("");
        }}
        onClick={() => {
          if (!open) openList();
        }}
        onFocus={(event) => event.currentTarget.select()}
        onBlur={() => {
          setOpen(false);
          if (selected) setText(selected.name);
        }}
        onKeyDown={onKeyDown}
      />
      {notInList ? (
        <p className="text-destructive pt-1 text-xs">This party is no longer active. Choose another.</p>
      ) : null}
      {open ? (
        <ul
          id={listId}
          role="listbox"
          aria-label="Matching parties"
          className={cn(
            "bg-popover text-popover-foreground absolute left-0 z-30 max-h-72 w-full min-w-64 overflow-y-auto rounded-lg border p-1 shadow-md",
            upwards ? "bottom-full mb-1" : "top-full mt-1",
          )}
        >
          {results.length === 0 ? (
            <li role="presentation" className="text-muted-foreground px-3 py-2 text-sm">
              No party matches &ldquo;{text.trim()}&rdquo;. New customers and suppliers are added under Parties.
            </li>
          ) : (
            results.map((option, index) => {
              const isActive = option.id === current?.id;
              return (
                <li
                  key={option.id}
                  id={optionId(option.id)}
                  role="option"
                  aria-selected={isActive}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseMove={(event) => {
                    if (!isActive && (event.movementX !== 0 || event.movementY !== 0)) setActive(index);
                  }}
                  onClick={() => {
                    choose(option);
                    onPicked();
                  }}
                  className={cn(
                    "flex cursor-pointer items-baseline justify-between gap-3 rounded-md border-l-2 border-transparent px-2.5 py-1.5 text-[13px]",
                    isActive && "border-primary bg-accent",
                  )}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{option.name}</span>
                    <span className="text-muted-foreground block truncate text-xs">{option.path}</span>
                  </span>
                  {option.code ? (
                    <span className="text-muted-foreground shrink-0 text-xs tabular-nums">{option.code}</span>
                  ) : null}
                </li>
              );
            })
          )}
        </ul>
      ) : null}
    </div>
  );
}
