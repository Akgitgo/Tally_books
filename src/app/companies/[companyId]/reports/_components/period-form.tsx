"use client";

import { useState, type KeyboardEvent, type ReactNode } from "react";
import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";

/** Plain data from the server (the labels are already written out): this file imports nothing server-only. */
export interface YearChoice {
  id: string;
  text: string;
  startDate: string;
  endDate: string;
}

export interface LedgerChoice {
  id: string;
  text: string;
}

/** A compact label above a control (12px, medium); the label is bound to the control by `id`. */
function ToolbarField({
  id,
  label,
  className,
  children,
}: {
  id: string;
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={className}>
      <label htmlFor={id} className="text-muted-foreground mb-1 block text-xs font-medium">
        {label}
      </label>
      {children}
    </div>
  );
}

/** Phones get 44px controls, everything else 36px (the app's density). */
const CONTROL = "h-11 sm:h-9";

/**
 * The period picker shared by every report: a financial-year select that FILLS the two date inputs, and the two date
 * inputs themselves. It is an ordinary GET form, so the URL carries the choice and can be shared or bookmarked. The
 * year select has no `name` on purpose: only `from`, `to` (and `ledgerId`) are sent, and without JavaScript the date
 * inputs still work. The server validates everything again; nothing here is trusted.
 *
 * On the Ledger statement the form also carries the ledger picker: a native select with a text box that narrows its
 * options (the box has no `name`, so it is never sent).
 *
 * A report "as at" one date (the Balance Sheet) passes `asOn` instead of `from` / `to`: the form then has ONE date
 * input (`asOn`) and the year select fills it with that year's last day.
 */
export function PeriodForm({
  years,
  from: initialFrom = "",
  to: initialTo = "",
  asOn: initialAsOn,
  hidden,
  ledgers,
  ledgerId,
}: {
  years: YearChoice[];
  from?: string;
  to?: string;
  /** Present only on a report as at one date: the "as at" date (use instead of `from` / `to`). */
  asOn?: string;
  /** Extra fields a report as at one date carries along (for example the ageing report's `kind`): sent as hidden inputs, so changing the date keeps them. */
  hidden?: Readonly<Record<string, string>>;
  /** Present only on the Ledger statement: the ledger picker. */
  ledgers?: LedgerChoice[];
  ledgerId?: string;
}) {
  const [from, setFrom] = useState(initialFrom);
  const [to, setTo] = useState(initialTo);
  const [asOn, setAsOn] = useState(initialAsOn ?? "");
  const [ledger, setLedger] = useState(ledgerId ?? "");
  const [filter, setFilter] = useState("");
  // The select shows the year whose dates are exactly the two inputs, else "Custom dates": no extra state to drift.
  const selectedYear = years.find((y) => y.startDate === from && y.endDate === to)?.id ?? "";
  const selectedYearEnd = years.find((y) => y.endDate === asOn)?.id ?? "";

  const needle = filter.trim().toLowerCase();
  const all = ledgers ?? [];
  const matches = needle ? all.filter((l) => l.text.toLowerCase().includes(needle)) : all;
  // The ledger that is chosen stays in the list even when it does not match, so the select never silently changes.
  const options = needle ? all.filter((l) => l.id === ledger || l.text.toLowerCase().includes(needle)) : all;

  function onFilterKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter") return;
    // Enter in the filter box must not submit the form: it picks the first match instead.
    event.preventDefault();
    const first = matches[0];
    if (first) setLedger(first.id);
  }

  if (initialAsOn !== undefined) {
    return (
      <form method="get" aria-label="Report date" className="min-w-0 space-y-3">
        {Object.entries(hidden ?? {}).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        <div className="grid grid-cols-2 items-end gap-x-3 gap-y-3 sm:flex sm:flex-wrap">
          <ToolbarField id="report-year-end" label="At the end of" className="col-span-2 sm:w-80">
            <Select
              id="report-year-end"
              value={selectedYearEnd}
              onChange={(event) => {
                const year = years.find((y) => y.id === event.target.value);
                if (year) setAsOn(year.endDate);
              }}
              className={CONTROL}
            >
              <option value="">Custom date</option>
              {years.map((y) => (
                <option key={y.id} value={y.id}>
                  {y.text}
                </option>
              ))}
            </Select>
          </ToolbarField>
          <ToolbarField id="report-as-on" label="As at" className="sm:w-40">
            <Input
              id="report-as-on"
              name="asOn"
              type="date"
              min="2000-01-01"
              max="2100-12-31"
              value={asOn}
              onChange={(event) => setAsOn(event.target.value)}
              required
              className={CONTROL}
            />
          </ToolbarField>
          <Button type="submit" className={`col-span-2 sm:col-span-1 ${CONTROL}`}>
            Show report
          </Button>
        </div>
      </form>
    );
  }

  return (
    <form method="get" aria-label="Report period" className="min-w-0 space-y-3">
      {ledgers ? (
        <div className="flex flex-wrap items-end gap-x-3 gap-y-3">
          <div className="relative w-full sm:w-56">
            <label htmlFor="report-ledger-find" className="sr-only">
              Find by name
            </label>
            <Icon
              name="search"
              className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
            />
            <Input
              id="report-ledger-find"
              type="search"
              autoComplete="off"
              placeholder="Find a ledger…"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              onKeyDown={onFilterKey}
              className={`${CONTROL} pl-9`}
            />
          </div>
          <ToolbarField id="report-ledger" label="Ledger" className="min-w-0 flex-1 basis-64">
            <Select
              id="report-ledger"
              name="ledgerId"
              value={ledger}
              onChange={(event) => setLedger(event.target.value)}
              required
              className={CONTROL}
            >
              <option value="">Choose a ledger</option>
              {options.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.text}
                </option>
              ))}
            </Select>
          </ToolbarField>
          <p role="status" className="sr-only">
            {needle ? `${matches.length} of ${all.length} ledgers match` : ""}
          </p>
        </div>
      ) : null}
      <div className="grid grid-cols-2 items-end gap-x-3 gap-y-3 sm:flex sm:flex-wrap">
        <ToolbarField id="report-year" label="Financial year" className="col-span-2 sm:w-80">
          <Select
            id="report-year"
            value={selectedYear}
            onChange={(event) => {
              const year = years.find((y) => y.id === event.target.value);
              if (year) {
                setFrom(year.startDate);
                setTo(year.endDate);
              }
            }}
            className={CONTROL}
          >
            <option value="">Custom dates</option>
            {years.map((y) => (
              <option key={y.id} value={y.id}>
                {y.text}
              </option>
            ))}
          </Select>
        </ToolbarField>
        <ToolbarField id="report-from" label="From" className="sm:w-40">
          <Input
            id="report-from"
            name="from"
            type="date"
            min="2000-01-01"
            max="2100-12-31"
            value={from}
            onChange={(event) => setFrom(event.target.value)}
            required
            className={CONTROL}
          />
        </ToolbarField>
        <ToolbarField id="report-to" label="To" className="sm:w-40">
          <Input
            id="report-to"
            name="to"
            type="date"
            min="2000-01-01"
            max="2100-12-31"
            value={to}
            onChange={(event) => setTo(event.target.value)}
            required
            className={CONTROL}
          />
        </ToolbarField>
        <Button type="submit" className={`col-span-2 sm:col-span-1 ${CONTROL}`}>
          Show report
        </Button>
      </div>
    </form>
  );
}
