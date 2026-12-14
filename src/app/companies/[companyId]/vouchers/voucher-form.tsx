"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, useTransition, type FormEvent, type KeyboardEvent } from "react";
import { Icon } from "@/components/icons";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { controlClass } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { FormMessages } from "../../_components/form-ui";
import { discardVoucherAction, saveVoucherAction } from "./actions";
import { GuidanceHint, ShortcutsHint } from "./entry-hints";
import {
  balanceFill,
  computeTotals,
  emptyLine,
  INITIAL_VOUCHER_STATE,
  isBlankLine,
  MAX_ROWS,
  MIN_ROWS,
  padRows,
  prepareLines,
  yearHint,
  type LedgerChoice,
  type LineProblem,
  type LineState,
  type VoucherActionState,
  type YearChoice,
} from "./entry-model";
import { LinesGrid } from "./lines-grid";
import { TotalsBar } from "./totals-bar";

/**
 * The voucher entry form, laid out as a voucher sheet: type, number and date on top, a tight grid of lines, and the
 * live totals with the buttons kept in view at the bottom. It creates a draft or edits an existing one; a POSTED
 * voucher never reaches this component (it has no edit control: it can only be reversed).
 *
 * Keyboard: Tab goes along the row; Enter moves on (ledger -> amount -> next row, a new row from the last one);
 * Ctrl+Enter (Cmd+Enter) saves the draft and Ctrl+Shift+Enter saves and posts (the same action as the button, with the
 * same checks); Alt+L adds a line, Alt+B balances the current line, Alt+Backspace/Delete removes it, `/` from an amount
 * returns to the ledger, the arrows move between rows. Enter never submits the form by accident.
 *
 * The company is bound by the page (a selection hint re-verified by the database, TIR-003); `voucherId` is the
 * TARGET draft being edited (TIR-004). A repeated submission cannot create two drafts: each form instance sends the
 * same idempotency key, which the database de-duplicates.
 */
export interface VoucherFormProps {
  companyId: string;
  /** The draft being edited, or null for a new voucher. */
  voucherId: string | null;
  type: string;
  typeLabel: string;
  guidance: { summary: string; points: readonly string[]; note: string };
  initial: { date: string; narration: string; lines: LineState[] };
  ledgers: LedgerChoice[];
  years: YearChoice[];
  canPost: boolean;
}

type Cell = "ledger" | "debit" | "credit" | "note";
type Intent = "save" | "post";

/** The key of the row a focused element belongs to. */
function rowOf(element: EventTarget | null): string | undefined {
  return element instanceof HTMLElement
    ? (element.closest<HTMLElement>("[data-row]")?.dataset.row ?? undefined)
    : undefined;
}

/** The cell of a row that a failed check is about: the ledger if none was chosen, otherwise its amount. */
function cellToFix(line: LineState): Cell {
  if (line.ledgerId === "") return "ledger";
  return line.credit.trim() !== "" && line.debit.trim() === "" ? "credit" : "debit";
}

export function VoucherForm({
  companyId,
  voucherId,
  type,
  typeLabel,
  guidance,
  initial,
  ledgers,
  years,
  canPost,
}: VoucherFormProps) {
  const uid = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const postRef = useRef<HTMLButtonElement>(null);
  const [date, setDate] = useState(initial.date);
  const [narration, setNarration] = useState(initial.narration);
  const [lines, setLines] = useState<LineState[]>(() => padRows(initial.lines));
  const nextKey = useRef(Math.max(initial.lines.length, MIN_ROWS));
  const idempotencyKey = useRef<string | null>(null);
  const pendingFocus = useRef<{ key: string; cell: Cell } | null>(null);
  const [state, setState] = useState<VoucherActionState>(INITIAL_VOUCHER_STATE);
  const [problems, setProblems] = useState<LineProblem[]>([]);
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  const [intent, setIntent] = useState<Intent | null>(null);
  const [pending, startTransition] = useTransition();

  const totals = computeTotals(lines);
  const hint = yearHint(date, years);

  // Move the focus once the row it belongs to has been rendered (a new row, or the row left after a removal).
  useEffect(() => {
    const target = pendingFocus.current;
    if (!target) return;
    pendingFocus.current = null;
    focusCell(target.key, target.cell);
  });

  // A new voucher starts on the ledger of its first line: the date is already today and the narration is optional.
  useEffect(() => {
    if (voucherId === null && !formRef.current?.contains(document.activeElement)) {
      const first = formRef.current?.querySelector<HTMLElement>('[data-cell="ledger"]');
      first?.focus({ preventScroll: true });
    }
  }, [voucherId]);

  function focusCell(key: string, cell: Cell) {
    formRef.current?.querySelector<HTMLElement>(`[data-line="${key}"][data-cell="${cell}"]`)?.focus();
  }

  /** Any edit makes the last result (a confirmation or a refusal about the previous attempt) out of date. */
  function touch() {
    if (state.message || state.error) setState(INITIAL_VOUCHER_STATE);
  }

  function updateLine(key: string, patch: Partial<LineState>) {
    touch();
    setLines((current) => current.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }

  function addRow(): string | null {
    if (lines.length >= MAX_ROWS) return null;
    const key = `line-${nextKey.current}`;
    nextKey.current += 1;
    setLines((current) => [...current, emptyLine(key)]);
    return key;
  }

  function addRowAndFocus() {
    touch();
    const created = addRow();
    if (created) pendingFocus.current = { key: created, cell: "ledger" };
  }

  function removeRow(key: string) {
    if (lines.length <= MIN_ROWS) return;
    touch();
    const at = lines.findIndex((l) => l.key === key);
    const neighbour = lines[at > 0 ? at - 1 : at + 1];
    if (neighbour) pendingFocus.current = { key: neighbour.key, cell: "ledger" };
    setLines((current) => current.filter((l) => l.key !== key));
  }

  /**
   * Fill the amount that makes debits equal credits into this line (what the other lines say, exactly). It only fills
   * a cell: nothing is saved or posted, and the person can still change it.
   */
  function balanceRow(key: string) {
    const fill = balanceFill(lines, key);
    if (!fill) return;
    updateLine(key, fill.side === "debit" ? { debit: fill.amount, credit: "" } : { credit: fill.amount, debit: "" });
    pendingFocus.current = { key, cell: fill.side };
  }

  /** The amount cell to start in after the ledger: the side that would balance an empty line, otherwise the debit. */
  function amountCellFor(key: string): Cell {
    const row = lines.find((l) => l.key === key);
    const empty = !row || (row.debit.trim() === "" && row.credit.trim() === "");
    return (empty ? balanceFill(lines, key)?.side : undefined) ?? "debit";
  }

  /** Focus the ledger of the row after `key`; from the last row, add a row (unless it is blank or the voucher balances). */
  function goToNextRow(key: string) {
    const at = lines.findIndex((l) => l.key === key);
    const next = lines[at + 1];
    if (next) return focusCell(next.key, "ledger");
    const current = lines[at];
    if (current && isBlankLine(current)) return saveRef.current?.focus();
    // Balanced: the voucher is complete, so Enter goes to Save draft (a harmless button) instead of opening another line.
    if (totals.balanced) return saveRef.current?.focus();
    addRowAndFocus();
  }

  /** Enter inside a text field: go to the next sensible cell instead of submitting the form. */
  function advance(target: HTMLInputElement) {
    const cell = target.dataset.cell;
    const key = target.dataset.line;
    if (cell === "date") return formRef.current?.querySelector<HTMLElement>('[data-cell="narration"]')?.focus();
    if (cell === "narration") return focusCell(lines[0]?.key ?? "", "ledger");
    if (!key) return;
    if (cell === "ledger") return focusCell(key, amountCellFor(key));
    // An amount ends the row: a debit with a value skips the credit cell (a line has only one side).
    if (cell === "debit" && target.value.trim() === "") return focusCell(key, "credit");
    return goToNextRow(key);
  }

  function onKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (event.defaultPrevented || event.nativeEvent.isComposing) return;
    const target = event.target;
    const cell = target instanceof HTMLElement ? target.dataset.cell : undefined;
    const row = rowOf(target);

    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      if (event.repeat || pending) return;
      // The same buttons, the same checks and the same server action as a click.
      if (event.shiftKey) {
        if (canPost && postRef.current) formRef.current?.requestSubmit(postRef.current);
      } else if (saveRef.current) {
        formRef.current?.requestSubmit(saveRef.current);
      }
      return;
    }

    // Alt shortcuts use the physical key (`code`), so they also work where Alt types a symbol.
    if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      if (event.code === "KeyL") {
        event.preventDefault();
        if (!pending) addRowAndFocus();
        return;
      }
      if (row && event.code === "KeyB") {
        event.preventDefault();
        if (!pending) balanceRow(row);
        return;
      }
      if (row && (event.code === "Backspace" || event.code === "Delete")) {
        event.preventDefault();
        if (!pending) removeRow(row);
        return;
      }
    }

    if (event.altKey || event.ctrlKey || event.metaKey) return;

    // "/" from an amount (where it is never a valid character) or from a row button: back to this line's ledger.
    if (event.key === "/" && row && (cell === "debit" || cell === "credit" || target instanceof HTMLButtonElement)) {
      event.preventDefault();
      focusCell(row, "ledger");
      return;
    }

    // Up and down move to the same cell of the neighbouring row (the ledger list uses the arrows itself).
    if ((event.key === "ArrowDown" || event.key === "ArrowUp") && !event.shiftKey && row) {
      if (cell === "debit" || cell === "credit" || cell === "note") {
        const at = lines.findIndex((l) => l.key === row);
        const neighbour = lines[at + (event.key === "ArrowDown" ? 1 : -1)];
        if (neighbour) {
          event.preventDefault();
          focusCell(neighbour.key, cell);
        }
        return;
      }
    }

    // Buttons keep their own Enter behaviour; only text fields are redirected.
    if (event.key === "Enter" && target instanceof HTMLInputElement) {
      event.preventDefault();
      advance(target);
    }
  }

  function send(which: Intent) {
    if (pending) return;
    const prepared = prepareLines(lines);
    if (prepared.problems.length > 0) {
      setProblems(prepared.problems);
      setState(INITIAL_VOUCHER_STATE);
      // Take the keyboard to the first line that needs attention.
      const bad = lines[(prepared.problems[0]?.row ?? 0) - 1];
      if (bad) pendingFocus.current = { key: bad.key, cell: cellToFix(bad) };
      return;
    }
    setProblems([]);
    setIntent(which);
    // One key per form instance: a double click (or a retry after a refusal) cannot create two drafts.
    idempotencyKey.current ??= globalThis.crypto.randomUUID();
    startTransition(async () => {
      const result = await saveVoucherAction(companyId, which, {
        id: voucherId,
        type,
        date,
        narration,
        lines: prepared.lines,
        idempotencyKey: voucherId ? null : idempotencyKey.current,
      });
      setState(result);
      setIntent(null);
    });
  }

  function discard() {
    if (pending || !voucherId) return;
    startTransition(async () => {
      setState(await discardVoucherAction(companyId, voucherId));
      setConfirmingDiscard(false);
    });
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    send(submitter?.value === "post" ? "post" : "save");
  }

  const dateId = `${uid}-date`;
  const narrationId = `${uid}-narration`;
  const headerControl = cn(controlClass, "h-11 sm:h-9");
  const saving = pending && intent === "save";
  const posting = pending && intent === "post";

  return (
    <form ref={formRef} onSubmit={onSubmit} onKeyDown={onKeyDown} noValidate className="space-y-3">
      <section aria-label="Voucher sheet" className="bg-card @container rounded-lg border">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b px-3 py-2 sm:px-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="info">{typeLabel}</Badge>
            <Badge variant="warning">Draft</Badge>
            <span className="text-muted-foreground text-xs">Number given when posted</span>
          </div>
          {voucherId ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={pending}
              aria-expanded={confirmingDiscard}
              className="text-destructive hover:bg-danger-soft hover:text-destructive h-9 sm:h-8"
              onClick={() => setConfirmingDiscard((v) => !v)}
            >
              Discard draft
            </Button>
          ) : null}
        </div>

        {confirmingDiscard && voucherId ? (
          <div
            role="group"
            aria-label="Confirm discarding this draft"
            className="bg-danger-soft flex flex-wrap items-center justify-between gap-3 border-b px-3 py-2.5 sm:px-4"
          >
            <p className="text-sm">
              Discard this draft? It never reaches your books and cannot be restored, but it stays in the audit history.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="destructive" size="sm" disabled={pending} onClick={discard}>
                Confirm discard
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmingDiscard(false)}>
                Keep editing
              </Button>
            </div>
          </div>
        ) : null}

        <div className="grid gap-3 px-3 py-3 sm:grid-cols-[11rem_minmax(0,1fr)] sm:px-4">
          <div className="space-y-1">
            <label htmlFor={dateId} className="block text-xs font-medium">
              Date
            </label>
            <input
              id={dateId}
              data-cell="date"
              type="date"
              required
              value={date}
              min="2000-01-01"
              max="2100-12-31"
              aria-describedby={`${dateId}-year`}
              className={headerControl}
              onChange={(event) => {
                touch();
                setDate(event.target.value);
              }}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor={narrationId} className="block text-xs font-medium">
              Narration (optional)
            </label>
            <input
              id={narrationId}
              data-cell="narration"
              value={narration}
              maxLength={500}
              autoComplete="off"
              className={headerControl}
              onChange={(event) => {
                touch();
                setNarration(event.target.value);
              }}
            />
          </div>
          <p id={`${dateId}-year`} className="text-muted-foreground text-xs sm:col-span-2 sm:-mt-1.5">
            <YearNote hint={hint} companyId={companyId} />
          </p>
        </div>

        <GuidanceHint typeLabel={typeLabel} guidance={guidance} />

        <LinesGrid
          idPrefix={uid}
          lines={lines}
          ledgers={ledgers}
          showErrors={problems.length > 0}
          unbalanced={!totals.balanced}
          canRemove={lines.length > MIN_ROWS && !pending}
          onChange={updateLine}
          onRemove={removeRow}
          onBalance={balanceRow}
          onPicked={(key) => focusCell(key, amountCellFor(key))}
        />

        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3 py-2 sm:px-4">
          <Button type="button" variant="outline" size="sm" disabled={pending} onClick={addRowAndFocus}>
            <Icon name="plus" className="size-3.5" />
            Add line
          </Button>
          <ShortcutsHint canPost={canPost} />
        </div>
      </section>

      <div className="bg-background sticky bottom-0 z-20 -mx-1 space-y-2 px-1 pt-1 pb-2">
        {problems.length > 0 ? (
          <Alert variant="error" role="alert" className="max-h-40 overflow-y-auto py-2">
            <p className="font-medium">Fix these before saving:</p>
            <ul className="list-disc pl-5">
              {problems.map((p) => (
                <li key={p.message}>{p.message}</li>
              ))}
            </ul>
          </Alert>
        ) : null}
        <FormMessages state={state} />
        {state.token === "kg_no_financial_year" || state.token === "kg_fy_locked" ? (
          <p className="text-sm">
            <Link
              className="text-primary underline underline-offset-4"
              href={`/companies/${companyId}/financial-years`}
            >
              Open Financial years
            </Link>{" "}
            to create a year for this date or to re-open a locked one.
          </p>
        ) : null}
        <TotalsBar
          totals={totals}
          actions={
            <>
              <Button
                ref={saveRef}
                type="submit"
                name="intent"
                value="save"
                variant={canPost ? "outline" : "default"}
                disabled={pending}
                aria-keyshortcuts="Control+Enter"
                title="Save draft (Ctrl+Enter)"
                className="h-11 sm:h-9"
              >
                {saving ? "Saving…" : "Save draft"}
              </Button>
              {canPost ? (
                <Button
                  ref={postRef}
                  type="submit"
                  name="intent"
                  value="post"
                  disabled={pending}
                  aria-keyshortcuts="Control+Shift+Enter"
                  title="Save and post (Ctrl+Shift+Enter)"
                  className="h-11 sm:h-9"
                >
                  {posting ? "Posting…" : "Save and post"}
                </Button>
              ) : null}
            </>
          }
        />
        {!canPost ? (
          <p className="text-muted-foreground text-xs">
            You can prepare and save drafts. Someone with permission to post vouchers reviews and posts them.
          </p>
        ) : null}
      </div>
    </form>
  );
}

/** What the date means for posting. Words, not colour; a hint only (posting re-checks in the database). */
function YearNote({ hint, companyId }: { hint: ReturnType<typeof yearHint>; companyId: string }) {
  switch (hint.kind) {
    case "open":
      return <>Financial year {hint.label} (open).</>;
    case "locked":
      return <>Financial year {hint.label} is locked: this date cannot be posted until the year is re-opened.</>;
    case "missing":
      return (
        <>
          No financial year covers this date, so it cannot be posted yet.{" "}
          <Link className="text-primary underline underline-offset-4" href={`/companies/${companyId}/financial-years`}>
            Financial years
          </Link>
        </>
      );
    default:
      return <>Enter the voucher date.</>;
  }
}
