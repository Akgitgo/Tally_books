"use client";

import Link from "next/link";
import {
  memo,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useTransition,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { Icon } from "@/components/icons";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatInr } from "@/lib/money";
import { cn } from "@/lib/utils";
import {
  balanceExplanation,
  badSides,
  balanceStatus,
  buildLines,
  canPostNow,
  computeTotals,
  countLedgers,
  entryOf,
  filterGroups,
  INITIAL_ACTION_STATE,
  ledgerOrder,
  MAX_LINES,
  parseAmount,
  problemOf,
  withSide,
  type Entries,
  type Entry,
  type GroupView,
  type LedgerView,
  type OpeningActionState,
  type Side,
  type YearView,
} from "./opening-model";

/**
 * The opening-balances entry table: every active ledger, grouped by its account group, with a Debit and a Credit cell.
 * A ledger has one side, so typing in one cell clears the other. Only ledgers with an amount become lines of the ONE
 * journal voucher; a search box and an "only ledgers with an amount" switch narrow what is shown without ever losing
 * a typed value. The totals stay in view at the bottom; "Save and post" is offered only when the two sides are equal
 * (the engine enforces the same rule: a difference is rejected, there is no suspense ledger; PROVISIONAL, CA-06).
 *
 * Keyboard: Tab goes along the row; Enter, Shift+Enter and the arrow keys move down and up the same column; Enter in the
 * search box goes to the first amount; Escape in the search box clears it. Enter never submits the form.
 *
 * The server action is bound to the company by the page (a selection hint re-verified by the database, TIR-003); the
 * browser sends the year it picked, the filled lines and an idempotency key (one per form instance, so a double click
 * cannot create two drafts). It sends no company, user or role id and no date: the date is the year's first day, taken
 * on the server.
 */
export interface OpeningFormProps {
  year: YearView;
  /** The voucher date for display, for example "1 Apr 2026". */
  dateLabel: string;
  groups: GroupView[];
  canPost: boolean;
  /** Where "Financial years" is, or null when this person may not open it. */
  yearsHref: string | null;
  save: (input: unknown) => Promise<OpeningActionState>;
}

type Intent = "save" | "post";

const amountClass =
  "border-input bg-card text-foreground focus-visible:border-ring focus-visible:ring-ring/30 aria-invalid:border-destructive block h-11 w-full rounded-md border px-2.5 text-right text-base tabular-nums outline-none transition-colors focus-visible:ring-3 disabled:cursor-not-allowed disabled:opacity-60 sm:h-9 sm:text-[13px]";

export function OpeningForm({ year, dateLabel, groups, canPost, yearsHref, save }: OpeningFormProps) {
  const uid = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const tableRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const idempotencyKey = useRef<string | null>(null);
  const pendingFocus = useRef<string | null>(null);
  const [entries, setEntries] = useState<Entries>({});
  const [query, setQuery] = useState("");
  const [onlyFilled, setOnlyFilled] = useState(false);
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const [attempted, setAttempted] = useState(false);
  const [problems, setProblems] = useState<{ name: string; message: string }[]>([]);
  const [state, setState] = useState<OpeningActionState>(INITIAL_ACTION_STATE);
  const [intent, setIntent] = useState<Intent | null>(null);
  const [pending, startTransition] = useTransition();

  const order = useMemo(() => ledgerOrder(groups), [groups]);
  const names = useMemo(() => new Map(groups.flatMap((g) => g.ledgers.map((l) => [l.id, l.name] as const))), [groups]);
  const totalLedgers = order.length;
  const visible = useMemo(() => filterGroups(groups, query, entries, onlyFilled), [groups, query, entries, onlyFilled]);
  const shown = countLedgers(visible);
  const totals = useMemo(() => computeTotals(entries), [entries]);
  const status = balanceStatus(totals);
  const postable = canPostNow(totals);
  const overflow = totals.filled > MAX_LINES;
  const explanation = balanceExplanation(totals);
  const unreadable = totals.invalid.length;

  // Move the focus once the row it belongs to has been rendered (after a failed check cleared the search).
  useEffect(() => {
    const id = pendingFocus.current;
    if (!id) return;
    pendingFocus.current = null;
    // The side that holds the amount (the debit cell when the row is still empty).
    const cells = Array.from(formRef.current?.querySelectorAll<HTMLInputElement>(`[data-ledger="${id}"]`) ?? []);
    (cells.find((cell) => cell.value.trim() !== "") ?? cells[0])?.focus();
  });

  /** Any edit makes the last refusal out of date. */
  const touch = useCallback(() => setState((s) => (s.error ? INITIAL_ACTION_STATE : s)), []);

  const onType = useCallback(
    (ledgerId: string, side: Side, value: string) => {
      touch();
      setEntries((current) => withSide(current, ledgerId, side, value));
    },
    [touch],
  );

  /**
   * Leaving a cell: a readable amount is shown exactly, two decimals, Indian grouping ("150000.5" becomes
   * "1,50,000.50"; the digits are the same), and its row may now complain about an unreadable one.
   */
  const onCommit = useCallback((ledgerId: string, side: Side, value: string) => {
    setTouched((current) => (current.has(ledgerId) ? current : new Set(current).add(ledgerId)));
    const parsed = parseAmount(value);
    if (parsed.kind === "ok") {
      const shown = formatInr(parsed.money);
      if (shown !== value) setEntries((current) => withSide(current, ledgerId, side, shown));
    }
  }, []);

  /** Entering a cell: the grouping commas are taken out so the digits can be edited, and the text is selected to overwrite. */
  const onEnter = useCallback((ledgerId: string, side: Side, input: HTMLInputElement) => {
    const parsed = parseAmount(input.value);
    if (parsed.kind === "ok" && input.value.includes(",")) {
      setEntries((current) => withSide(current, ledgerId, side, parsed.text));
    }
    requestAnimationFrame(() => input.select());
  }, []);

  function onKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (event.defaultPrevented || event.nativeEvent.isComposing) return;
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;

    if (target.dataset.role === "search") {
      if (event.key === "Enter") {
        event.preventDefault();
        tableRef.current?.querySelector<HTMLElement>('input[data-side="debit"]')?.focus();
      } else if (event.key === "Escape" && query !== "") {
        event.preventDefault();
        setQuery("");
      }
      return;
    }

    const side = target.dataset.side;
    if (side && (event.key === "Enter" || event.key === "ArrowDown" || event.key === "ArrowUp")) {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      const cells = Array.from(
        tableRef.current?.querySelectorAll<HTMLInputElement>(`input[data-side="${side}"]`) ?? [],
      );
      const at = cells.indexOf(target);
      const step = event.key === "ArrowUp" || (event.key === "Enter" && event.shiftKey) ? -1 : 1;
      const next = cells[at + step];
      if (next) next.focus();
      else if (event.key === "Enter" && step === 1) saveRef.current?.focus();
      return;
    }
    // Enter in any other field (the filter switch) must not submit the form by accident.
    if (event.key === "Enter") event.preventDefault();
  }

  function send(which: Intent) {
    if (pending) return;
    const built = buildLines(order, entries);
    setAttempted(true);
    if (built.problems.length > 0) {
      setProblems(built.problems.map((p) => ({ name: names.get(p.ledgerId) ?? "Ledger", message: p.message })));
      setState(INITIAL_ACTION_STATE);
      // Show every row again and take the keyboard to the first cell that needs attention.
      setQuery("");
      setOnlyFilled(false);
      pendingFocus.current = built.problems[0]?.ledgerId ?? null;
      return;
    }
    setProblems([]);
    if (built.lines.length === 0) {
      setState({ error: "Enter an opening balance for at least one ledger first.", token: null });
      return;
    }
    if (built.overflow) {
      setState({ error: `A voucher holds at most ${MAX_LINES} lines: clear some ledgers first.`, token: null });
      return;
    }
    if (which === "post" && !postable) {
      setState({
        error: "Total debits and total credits must be equal before the opening balances can be posted.",
        token: null,
      });
      return;
    }
    setIntent(which);
    idempotencyKey.current ??= globalThis.crypto.randomUUID();
    startTransition(async () => {
      const result = await save({
        intent: which,
        yearId: year.id,
        lines: built.lines,
        idempotencyKey: idempotencyKey.current,
      });
      setState(result);
      setIntent(null);
    });
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    send(submitter?.value === "post" ? "post" : "save");
  }

  const saving = pending && intent === "save";
  const posting = pending && intent === "post";
  const nothingYet = status === "empty";

  return (
    <form ref={formRef} onSubmit={onSubmit} onKeyDown={onKeyDown} noValidate className="space-y-3">
      <section aria-label="Opening balance entry" className="bg-card rounded-lg border">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-3 py-2.5 sm:px-4">
          <div className="relative min-w-0 flex-1 basis-56 sm:max-w-xs">
            <Icon
              name="search"
              className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
            />
            <input
              ref={searchRef}
              data-role="search"
              type="search"
              value={query}
              aria-label="Search ledgers by name or code"
              placeholder="Search ledgers by name or code"
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => setQuery(event.target.value)}
              className="border-input bg-card placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/30 h-11 w-full rounded-md border pr-8 pl-8 text-base outline-none focus-visible:ring-3 sm:h-9 sm:text-[13px] [&::-webkit-search-cancel-button]:hidden"
            />
            {query !== "" ? (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setQuery("");
                  searchRef.current?.focus();
                }}
                className="text-muted-foreground hover:text-foreground focus-visible:ring-ring absolute top-1/2 right-1.5 grid size-7 -translate-y-1/2 place-items-center rounded outline-none focus-visible:ring-2"
              >
                <Icon name="x" className="size-3.5" />
              </button>
            ) : null}
          </div>
          <label className="inline-flex min-h-8 cursor-pointer items-center gap-2 text-[13px]">
            <input
              type="checkbox"
              checked={onlyFilled}
              onChange={(event) => setOnlyFilled(event.target.checked)}
              className="accent-primary size-4"
            />
            Only ledgers with an amount
          </label>
          <p className="text-muted-foreground text-xs sm:ml-auto">
            <span role="status">
              {shown === totalLedgers
                ? `${totalLedgers} ledger${totalLedgers === 1 ? "" : "s"}`
                : `${shown} of ${totalLedgers} ledgers shown`}
            </span>
            {" · "}
            {totals.filled} with an amount
          </p>
        </div>

        <div ref={tableRef}>
          {visible.length === 0 ? (
            <div className="px-4 py-10 text-center text-sm">
              <p className="font-medium">
                {onlyFilled && query.trim() === "" ? "No ledger has an amount yet." : "No ledger matches your search."}
              </p>
              <p className="text-muted-foreground mt-1 text-[13px]">
                Amounts you have typed are kept while you search.
              </p>
            </div>
          ) : (
            <table
              role="table"
              aria-label={`Opening balances for financial year ${year.label}, dated ${dateLabel}`}
              className="block w-full text-[13px] sm:table"
            >
              <colgroup>
                <col />
                <col className="sm:w-44" />
                <col className="sm:w-44" />
              </colgroup>
              <thead role="rowgroup" className="hidden sm:table-header-group">
                <tr role="row" className="text-muted-foreground text-xs font-medium">
                  <th
                    role="columnheader"
                    scope="col"
                    className="bg-muted sticky top-12 z-[1] px-3 py-2 text-left sm:px-4"
                  >
                    Ledger
                  </th>
                  <th role="columnheader" scope="col" className="bg-muted sticky top-12 z-[1] px-3 py-2 text-right">
                    Debit (Dr)
                  </th>
                  <th role="columnheader" scope="col" className="bg-muted sticky top-12 z-[1] px-3 py-2 text-right">
                    Credit (Cr)
                  </th>
                </tr>
              </thead>
              {visible.map((group) => (
                <GroupRows
                  key={group.path}
                  group={group}
                  entries={entries}
                  uid={uid}
                  attempted={attempted}
                  touched={touched}
                  onType={onType}
                  onEnter={onEnter}
                  onCommit={onCommit}
                />
              ))}
            </table>
          )}
        </div>
      </section>

      <div className="bg-background sticky bottom-0 z-20 -mx-1 space-y-2 px-1 pt-1 pb-2">
        {problems.length > 0 ? (
          <Alert variant="error" role="alert" className="max-h-40 overflow-y-auto py-2">
            <p className="font-medium">Fix these before saving:</p>
            <ul className="list-disc pl-5">
              {problems.map((p) => (
                <li key={`${p.name}-${p.message}`}>
                  {p.name}: {p.message}
                </li>
              ))}
            </ul>
          </Alert>
        ) : null}
        {overflow ? (
          <Alert variant="warning" role="status" className="py-2">
            <p className="font-medium">
              {totals.filled} ledgers have an amount, but a voucher holds at most {MAX_LINES} lines.
            </p>
            <p className="text-[13px]">
              Clear some ledgers to continue. The rest can be entered in a separate journal voucher dated on the first
              day of the year.
            </p>
          </Alert>
        ) : null}
        {state.error ? (
          <Alert variant="error" role="alert">
            {state.error}
          </Alert>
        ) : null}
        {state.token === "kg_no_financial_year" || state.token === "kg_fy_locked" ? (
          <p className="text-sm">
            {yearsHref ? (
              <Link className="text-primary underline underline-offset-4" href={yearsHref}>
                Open Financial years
              </Link>
            ) : (
              "Financial years"
            )}{" "}
            to create a year or to re-open a locked one.
          </p>
        ) : null}

        <div className="bg-card flex flex-wrap items-center justify-between gap-x-6 gap-y-2.5 rounded-lg border px-3 py-2.5 shadow-xs sm:px-4">
          <div
            role="group"
            aria-label="Opening balance totals"
            className="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-2"
          >
            <dl className="flex flex-wrap gap-x-6 gap-y-1">
              <Total
                label="Debit total"
                testId="opening-debit-total"
                value={formatInr(totals.debit, { symbol: true })}
              />
              <Total
                label="Credit total"
                testId="opening-credit-total"
                value={formatInr(totals.credit, { symbol: true })}
              />
              <Total
                label="Difference"
                testId="opening-difference"
                value={formatInr(totals.difference, { symbol: true })}
                emphasis={status === "unbalanced"}
              />
            </dl>
            {/* The words change only when the state flips (never with the amounts), so this polite region does not chatter. */}
            <p role="status" className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-sm">
              {status === "balanced" ? (
                <Badge variant="success">
                  <Icon name="check" className="size-3" /> Balanced
                </Badge>
              ) : status === "empty" ? (
                <Badge variant="neutral">
                  <Icon name="info" className="size-3" /> Nothing entered yet
                </Badge>
              ) : (
                <Badge variant="warning">
                  <Icon name="alert" className="size-3" /> Not balanced
                </Badge>
              )}
              {unreadable > 0 || overflow || explanation ? (
                <span className="text-muted-foreground text-xs">
                  {unreadable > 0
                    ? `${unreadable} ledger${unreadable === 1 ? " has" : "s have"} an amount that cannot be read.`
                    : explanation}
                </span>
              ) : null}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              ref={saveRef}
              type="submit"
              name="intent"
              value="save"
              variant={canPost ? "outline" : "default"}
              disabled={pending || nothingYet || overflow}
              className="h-11 sm:h-9"
            >
              {saving ? "Saving…" : "Save draft"}
            </Button>
            {canPost ? (
              <Button
                type="submit"
                name="intent"
                value="post"
                disabled={pending || !postable}
                title={postable ? undefined : "Total debits and credits must be equal before posting"}
                className="h-11 sm:h-9"
              >
                {posting ? "Posting…" : "Save and post"}
              </Button>
            ) : null}
          </div>
        </div>
      </div>
      <p className="text-muted-foreground text-xs">
        {canPost
          ? `Saved as a journal voucher dated ${dateLabel}, narrated “Opening balances”. A difference between debits and credits is not accepted.`
          : "You can prepare and save a draft. Someone with permission to post vouchers reviews and posts it."}
      </p>
    </form>
  );
}

function Total({
  label,
  value,
  testId,
  emphasis,
}: {
  label: string;
  value: string;
  testId: string;
  emphasis?: boolean;
}) {
  return (
    <div>
      <dt className="text-muted-foreground text-[11px] leading-4 font-medium">{label}</dt>
      <dd
        className={cn("text-sm leading-5 font-semibold tabular-nums sm:text-[15px]", emphasis && "text-warning")}
        data-testid={testId}
      >
        {value}
      </dd>
    </div>
  );
}

/** One account group: its heading row and a row per ledger. A body of its own, so each group is a row group. */
const GroupRows = memo(function GroupRows({
  group,
  entries,
  uid,
  attempted,
  touched,
  onType,
  onEnter,
  onCommit,
}: {
  group: GroupView;
  entries: Entries;
  uid: string;
  attempted: boolean;
  touched: ReadonlySet<string>;
  onType: (ledgerId: string, side: Side, value: string) => void;
  onEnter: (ledgerId: string, side: Side, input: HTMLInputElement) => void;
  onCommit: (ledgerId: string, side: Side, value: string) => void;
}) {
  const parts = group.path.split(" / ");
  const leaf = parts.pop() ?? group.path;
  return (
    <tbody role="rowgroup" className="block sm:table-row-group">
      <tr role="row" className="bg-muted/60 block border-t sm:table-row">
        <th
          role="rowheader"
          scope="rowgroup"
          colSpan={3}
          className="block px-3 py-1.5 text-left text-xs font-semibold sm:table-cell sm:px-4"
        >
          {parts.length > 0 ? <span className="text-muted-foreground font-medium">{parts.join(" / ")} / </span> : null}
          {leaf}
        </th>
      </tr>
      {group.ledgers.map((ledger) => (
        <LedgerRow
          key={ledger.id}
          ledger={ledger}
          entry={entryOf(entries, ledger.id)}
          uid={uid}
          showProblem={attempted || touched.has(ledger.id)}
          onType={onType}
          onEnter={onEnter}
          onCommit={onCommit}
        />
      ))}
    </tbody>
  );
});

const LedgerRow = memo(function LedgerRow({
  ledger,
  entry,
  uid,
  showProblem,
  onType,
  onEnter,
  onCommit,
}: {
  ledger: LedgerView;
  entry: Entry;
  uid: string;
  showProblem: boolean;
  onType: (ledgerId: string, side: Side, value: string) => void;
  onEnter: (ledgerId: string, side: Side, input: HTMLInputElement) => void;
  onCommit: (ledgerId: string, side: Side, value: string) => void;
}) {
  const problem = showProblem ? problemOf(entry) : null;
  const marked = problem ? badSides(entry) : [];
  const problemId = `${uid}-${ledger.id}-problem`;
  return (
    <tr
      role="row"
      className="hover:bg-muted/40 focus-within:bg-muted/40 grid grid-cols-2 gap-x-2 border-t px-3 py-2 transition-colors sm:table-row sm:px-0 sm:py-0"
    >
      <th
        role="rowheader"
        scope="row"
        className="col-span-2 min-w-0 pb-1.5 text-left font-normal sm:table-cell sm:px-4 sm:py-0.5 sm:pb-0.5"
      >
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <span className="font-medium break-words">{ledger.name}</span>
          {ledger.code ? <span className="text-muted-foreground text-xs tabular-nums">{ledger.code}</span> : null}
        </span>
        {problem ? (
          <span id={problemId} className="text-destructive block text-xs">
            {problem}
          </span>
        ) : null}
      </th>
      {(["debit", "credit"] as const).map((side) => (
        <td key={side} role="cell" className="min-w-0 sm:table-cell sm:px-3 sm:py-0.5">
          <span aria-hidden="true" className="text-muted-foreground mb-0.5 block text-[11px] sm:hidden">
            {side === "debit" ? "Debit (Dr)" : "Credit (Cr)"}
          </span>
          <input
            type="text"
            inputMode="decimal"
            autoComplete="off"
            spellCheck={false}
            data-ledger={ledger.id}
            data-side={side}
            aria-label={`${side === "debit" ? "Debit" : "Credit"} amount for ${ledger.name}`}
            aria-invalid={marked.includes(side) ? true : undefined}
            aria-describedby={marked.includes(side) ? problemId : undefined}
            value={entry[side]}
            className={cn(amountClass, entry[side].trim() !== "" && "font-medium")}
            onChange={(event) => onType(ledger.id, side, event.target.value)}
            onFocus={(event) => onEnter(ledger.id, side, event.currentTarget)}
            onBlur={(event) => onCommit(ledger.id, side, event.currentTarget.value)}
          />
        </td>
      ))}
    </tr>
  );
});
