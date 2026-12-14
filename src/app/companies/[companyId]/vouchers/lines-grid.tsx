"use client";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/icons";
import { cn } from "@/lib/utils";
import {
  balanceFill,
  parseAmountInput,
  rowIssues,
  type LedgerChoice,
  type LineState,
  type RowIssue,
} from "./entry-model";
import { CELL_INPUT, LedgerPicker } from "./ledger-picker";

/**
 * Column layout once the grid is wide enough to be a table (container query `@2xl`, about 42rem of room: it follows
 * the space the grid really has, not the screen, so a side navigation cannot squeeze it): row number, ledger,
 * debit, credit, line narration, actions. Below that every row is a small card with labelled fields.
 */
const ROW_COLUMNS = "@2xl:grid-cols-[2.25rem_minmax(0,2.2fr)_8.5rem_8.5rem_minmax(0,1.4fr)_7.25rem]";
const CELL = "min-w-0 @2xl:border-l";

/**
 * The lines of a voucher, as a voucher sheet: a tight table of 36px rows with right-aligned amounts. Each row is a
 * labelled group ("Line 1") of a ledger picker, a debit, a credit and an optional line narration, plus the row's
 * actions. Every field has a real <label> that includes the line number ("Debit for line 2"): in the table layout the
 * labels are hidden visually and a header row names the columns instead.
 *
 * Keyboard behaviour (Enter along the row, a new row from the last cell, the shortcuts) is handled by the form that
 * owns this grid. The Balance helper only fills a cell; it never saves anything.
 */
export function LinesGrid({
  idPrefix,
  lines,
  ledgers,
  showErrors,
  unbalanced,
  canRemove,
  onChange,
  onRemove,
  onBalance,
  onPicked,
}: {
  idPrefix: string;
  lines: readonly LineState[];
  ledgers: readonly LedgerChoice[];
  /** After a failed save, rows with a problem are marked as invalid. */
  showErrors: boolean;
  /** The voucher does not balance yet: only then is the Balance helper offered (and worked out) on the rows. */
  unbalanced: boolean;
  canRemove: boolean;
  onChange: (key: string, patch: Partial<LineState>) => void;
  onRemove: (key: string) => void;
  onBalance: (key: string) => void;
  onPicked: (key: string) => void;
}) {
  return (
    <div className="@container">
      <div
        aria-hidden="true"
        className={cn(
          "text-muted-foreground bg-muted/50 hidden h-8 items-center border-y text-xs font-medium @2xl:grid",
          ROW_COLUMNS,
        )}
      >
        <span className="text-center">#</span>
        <span className="px-2.5">Ledger</span>
        <span className="px-2.5 text-right">Debit (₹)</span>
        <span className="px-2.5 text-right">Credit (₹)</span>
        <span className="px-2.5">Narration</span>
        <span />
      </div>
      <ol className="flex flex-col gap-3 p-3 @2xl:gap-0 @2xl:p-0">
        {lines.map((line, index) => {
          const n = index + 1;
          const base = `${idPrefix}-${line.key}`;
          const issues = rowIssues(line, showErrors);
          const fill = unbalanced ? balanceFill(lines, line.key) : null;
          const issueId = `${base}-issues`;
          const has = (field: RowIssue["field"]) => issues.some((i) => i.field === field);
          const debit = parseAmountInput(line.debit);
          const credit = parseAmountInput(line.credit);
          return (
            <li
              key={line.key}
              role="group"
              aria-label={`Line ${n}`}
              data-row={line.key}
              className={cn(
                "group/row bg-card grid grid-cols-2 gap-x-3 gap-y-2 rounded-lg border p-3",
                "@2xl:items-stretch @2xl:gap-0 @2xl:rounded-none @2xl:border-0 @2xl:border-b @2xl:bg-transparent @2xl:p-0",
                "@2xl:hover:bg-muted/40 @2xl:focus-within:bg-accent/50",
                ROW_COLUMNS,
              )}
            >
              <div
                aria-hidden="true"
                className="text-muted-foreground order-1 flex items-center text-xs font-semibold @2xl:order-none @2xl:justify-center @2xl:font-normal @2xl:tabular-nums"
              >
                <span className="@2xl:hidden">Line {n}</span>
                <span className="hidden @2xl:inline">{n}</span>
              </div>

              <div className={cn(CELL, "order-3 col-span-2 @2xl:order-none @2xl:col-span-1")}>
                <label htmlFor={`${base}-ledger`} className="sr-only">
                  Ledger for line {n}
                </label>
                <LedgerPicker
                  id={`${base}-ledger`}
                  options={ledgers}
                  value={line.ledgerId}
                  fallbackLabel={line.ledgerLabel}
                  invalid={has("ledger")}
                  describedBy={has("ledger") ? issueId : undefined}
                  dataLine={line.key}
                  onSelect={(ledgerId) => onChange(line.key, { ledgerId })}
                  onPicked={() => onPicked(line.key)}
                />
              </div>

              <AmountCell
                id={`${base}-debit`}
                label="Debit"
                line={n}
                cell="debit"
                lineKey={line.key}
                value={line.debit}
                invalid={debit.kind === "invalid" || has("debit") || has("amount")}
                describedBy={issues.some((i) => i.field === "debit" || i.field === "amount") ? issueId : undefined}
                onChange={(value) =>
                  onChange(line.key, { debit: value, ...(value.trim() !== "" ? { credit: "" } : {}) })
                }
                onNormalise={(value) => onChange(line.key, { debit: value })}
              />
              <AmountCell
                id={`${base}-credit`}
                label="Credit"
                line={n}
                cell="credit"
                lineKey={line.key}
                value={line.credit}
                invalid={credit.kind === "invalid" || has("credit") || has("amount")}
                describedBy={issues.some((i) => i.field === "credit" || i.field === "amount") ? issueId : undefined}
                onChange={(value) =>
                  onChange(line.key, { credit: value, ...(value.trim() !== "" ? { debit: "" } : {}) })
                }
                onNormalise={(value) => onChange(line.key, { credit: value })}
              />

              <div className={cn(CELL, "order-6 col-span-2 @2xl:order-none @2xl:col-span-1")}>
                <label htmlFor={`${base}-note`} className="sr-only">
                  Narration for line {n}
                </label>
                <input
                  id={`${base}-note`}
                  data-line={line.key}
                  data-cell="note"
                  value={line.narration}
                  maxLength={200}
                  autoComplete="off"
                  placeholder="Narration (optional)"
                  className={cn(CELL_INPUT, "@2xl:placeholder:text-transparent")}
                  onChange={(event) => onChange(line.key, { narration: event.target.value })}
                />
              </div>

              <div className={cn(CELL, "order-2 flex items-center justify-end gap-1 @2xl:order-none @2xl:px-1")}>
                {fill ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-label={`Balance line ${n}`}
                    aria-keyshortcuts="Alt+B"
                    title="Fill in the amount that makes debits equal credits. Alt+B"
                    className="h-11 scroll-mb-40 px-3 text-xs @2xl:invisible @2xl:h-7 @2xl:px-2 @2xl:group-focus-within/row:visible @2xl:group-hover/row:visible"
                    onClick={() => onBalance(line.key)}
                  >
                    Balance
                  </Button>
                ) : null}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={!canRemove}
                  aria-label={`Remove line ${n}`}
                  aria-keyshortcuts="Alt+Backspace"
                  title="Remove this line. Alt+Backspace"
                  className="text-muted-foreground hover:text-destructive size-11 scroll-mb-40 p-0 @2xl:size-7"
                  onClick={() => onRemove(line.key)}
                >
                  <Icon name="x" className="size-4" />
                </Button>
              </div>

              {issues.length > 0 ? (
                <p
                  id={issueId}
                  className="text-destructive order-7 col-span-2 flex items-start gap-1.5 text-xs @2xl:order-none @2xl:col-span-full @2xl:border-l-2 @2xl:border-destructive @2xl:bg-danger-soft @2xl:px-3 @2xl:py-1"
                >
                  <Icon name="alert" className="mt-px size-3.5 shrink-0" />
                  <span>{issues.map((i) => i.message).join(" ")}</span>
                </p>
              ) : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function AmountCell({
  id,
  label,
  line,
  cell,
  lineKey,
  value,
  invalid,
  describedBy,
  onChange,
  onNormalise,
}: {
  id: string;
  label: string;
  line: number;
  cell: "debit" | "credit";
  lineKey: string;
  value: string;
  invalid: boolean;
  describedBy: string | undefined;
  onChange: (value: string) => void;
  /** Called on leaving the cell with the amount in its canonical form ("1,500.5" becomes "1500.50"). */
  onNormalise: (value: string) => void;
}) {
  return (
    <div className={cn(CELL, cell === "debit" ? "order-4" : "order-5", "@2xl:order-none")}>
      <label htmlFor={id} className="mb-1 block text-xs font-medium @2xl:sr-only">
        {label}
        <span className="sr-only"> for line {line}</span>
      </label>
      <input
        id={id}
        data-line={lineKey}
        data-cell={cell}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        spellCheck={false}
        value={value}
        aria-invalid={invalid ? true : undefined}
        aria-describedby={describedBy}
        className={cn(CELL_INPUT, "text-right tabular-nums")}
        onChange={(event) => onChange(event.target.value)}
        onBlur={(event) => {
          const parsed = parseAmountInput(event.target.value);
          if (parsed.kind === "ok" && parsed.text !== event.target.value) onNormalise(parsed.text);
        }}
      />
    </div>
  );
}
