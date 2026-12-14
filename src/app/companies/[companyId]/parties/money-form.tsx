"use client";

import Link from "next/link";
import { useActionState, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Icon } from "@/components/icons";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Field } from "../../_components/form-ui";
import { payMoneyAction, receiveMoneyAction } from "./actions";
import { submitByHand } from "./manual-submit";
import {
  amountProblem,
  INITIAL_PARTY_FORM,
  isFinancialYearProblem,
  type AccountOption,
  type PartyFormState,
} from "./party-model";

/*
 * Receive money from a party / pay money to a party. Each submit becomes an ordinary Receipt or Payment voucher
 * through the posting engine (a receipt is Dr cash or bank, Cr the party; a payment is Dr the party, Cr cash or bank).
 * The page's company is passed to the action (a selection hint, re-verified by the database, TIR-003). `partyLedgerId` and `cashOrBankLedgerId` are TARGETS the database resolves inside the verified company
 * (TIR-004). The amount stays TEXT from the keyboard to the database; it is never turned into a JavaScript number.
 *
 * The idempotency key is made in the browser (`crypto.randomUUID`) for each form instance and renewed after every
 * success, so a double click or a repeated submit can never create two vouchers, while a second, deliberate receipt
 * always gets its own key.
 */

export type Direction = "receive" | "pay";

/** 44px controls on a phone, 36px from the tablet width up. */
const CONTROL = "h-11 sm:h-9";

const COPY: Record<Direction, { submit: string; hint: string; narration: (party: string) => string }> = {
  receive: {
    submit: "Receive money",
    hint: "Received in: where the money went in.",
    narration: (party) => `Received from ${party}`,
  },
  pay: { submit: "Pay money", hint: "Paid from: where the money came from.", narration: (party) => `Paid to ${party}` },
};

function MoneyForm({
  companyId,
  direction,
  partyId,
  partyName,
  accounts,
  defaultDate,
  canPost,
  canViewVouchers,
  canOpenYears,
  idempotencyKey,
  onDone,
}: {
  companyId: string;
  direction: Direction;
  partyId: string;
  partyName: string;
  accounts: readonly AccountOption[];
  defaultDate: string;
  canPost: boolean;
  canViewVouchers: boolean;
  canOpenYears: boolean;
  idempotencyKey: string;
  onDone: () => void;
}) {
  const uid = useId();
  const copy = COPY[direction];
  const defaultNarration = copy.narration(partyName);
  const action = direction === "receive" ? receiveMoneyAction : payMoneyAction;
  const run = async (previous: PartyFormState, formData: FormData): Promise<PartyFormState> => {
    const next = await action(companyId, previous, formData);
    if (next.done) onDone(); // a new key for the next entry
    return next;
  };
  const [state, formAction, pending] = useActionState(run, INITIAL_PARTY_FORM);

  const [accountId, setAccountId] = useState(accounts.length === 1 ? (accounts[0]?.id ?? "") : "");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(defaultDate);
  const [narration, setNarration] = useState(defaultNarration);
  const [attempted, setAttempted] = useState(false);
  // After a success the next entry starts empty (account and date stay: several receipts often share them). A refusal
  // keeps everything typed. Derived while rendering, from the new result, rather than in an effect.
  const [seen, setSeen] = useState(state);
  if (seen !== state) {
    setSeen(state);
    if (state.done) {
      setAmount("");
      setNarration(defaultNarration);
      setAttempted(false);
    }
  }

  const amountRef = useRef<HTMLInputElement>(null);
  const accountRef = useRef<HTMLSelectElement>(null);
  const problem = amountProblem(amount);
  const showAmountProblem = problem !== null && (amount.trim() !== "" || attempted);
  const showAccountProblem = attempted && accountId === "";

  // Obvious mistakes are caught here without a round trip; the server checks everything again.
  const check = () => {
    if (accountId !== "" && problem === null) return true;
    setAttempted(true);
    (accountId === "" ? accountRef : amountRef).current?.focus();
    return false;
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => submitByHand(formAction, check)(event);

  return (
    <form action={formAction} onSubmit={onSubmit} className="space-y-3" noValidate>
      <input type="hidden" name="partyLedgerId" value={partyId} />
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
      <div className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,0.9fr)_minmax(0,1.4fr)]">
        <Field id={`${uid}-account`} label="Cash or bank account" hint={copy.hint}>
          <Select
            id={`${uid}-account`}
            name="cashOrBankLedgerId"
            ref={accountRef}
            value={accountId}
            onChange={(event) => setAccountId(event.target.value)}
            aria-invalid={showAccountProblem || undefined}
            aria-describedby={`${uid}-account-hint${showAccountProblem ? ` ${uid}-account-error` : ""}`}
            className={CONTROL}
          >
            <option value="">Choose an account…</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.hint ? `${a.label} (${a.hint})` : a.label}
              </option>
            ))}
          </Select>
          {showAccountProblem ? (
            <p id={`${uid}-account-error`} className="text-destructive text-[13px]">
              Choose the cash or bank account.
            </p>
          ) : null}
        </Field>
        <Field id={`${uid}-amount`} label="Amount (₹)" hint="For example 1500 or 1500.50.">
          <Input
            id={`${uid}-amount`}
            name="amount"
            ref={amountRef}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            autoFocus
            required
            maxLength={30}
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            aria-invalid={showAmountProblem || undefined}
            aria-describedby={`${uid}-amount-hint${showAmountProblem ? ` ${uid}-amount-error` : ""}`}
            className={`${CONTROL} tabular-nums`}
          />
          {showAmountProblem ? (
            <p id={`${uid}-amount-error`} className="text-destructive text-[13px]" aria-live="polite">
              {problem}
            </p>
          ) : null}
        </Field>
        <Field id={`${uid}-date`} label="Date">
          <Input
            id={`${uid}-date`}
            name="date"
            type="date"
            required
            value={date}
            onChange={(event) => setDate(event.target.value)}
            className={CONTROL}
          />
        </Field>
        <Field id={`${uid}-narration`} label="Narration (optional)">
          <Input
            id={`${uid}-narration`}
            name="narration"
            maxLength={500}
            autoComplete="off"
            value={narration}
            onChange={(event) => setNarration(event.target.value)}
            className={CONTROL}
          />
        </Field>
      </div>

      {canPost ? null : (
        <p className="text-muted-foreground text-[13px]">
          You can enter this, but you do not have posting rights: it will be saved as a draft for someone to post.
        </p>
      )}

      {state.error ? (
        <Alert variant="error" role="alert" className="px-3 py-2 text-[13px]">
          {state.error}
          {isFinancialYearProblem(state.token) && canOpenYears ? (
            <>
              {" "}
              <Link
                href={`/companies/${companyId}/financial-years`}
                className="font-medium underline underline-offset-4"
              >
                Open Financial years
              </Link>
            </>
          ) : null}
        </Alert>
      ) : null}
      {state.done ? (
        <Alert variant="success" role="status" className="px-3 py-2 text-[13px]">
          {state.message}
          {canViewVouchers ? (
            <>
              {" "}
              <Link
                href={`/companies/${companyId}/vouchers/${state.done.voucherId}`}
                className="font-medium underline underline-offset-4"
              >
                {state.done.number
                  ? `View ${state.done.label} ${state.done.number}`
                  : `View the draft ${state.done.label.toLowerCase()}`}
              </Link>
            </>
          ) : null}
        </Alert>
      ) : null}

      <Button type="submit" disabled={pending} className={CONTROL}>
        {pending ? "Saving…" : copy.submit}
      </Button>
    </form>
  );
}

/**
 * The balance block, the two buttons and the form they open, on a party's page. `hero` is the server-rendered balance
 * content shown on the left of the card; the Receive / Pay buttons sit on its right and the form opens below it, inside
 * the same card. `initial` opens a form straight away (the list's row buttons link here with `?action=receive` or
 * `?action=pay`). The idempotency key lives here, so switching between Receive and Pay never reuses one that was
 * already spent.
 */
export function MoneyPanel({
  companyId,
  partyId,
  partyName,
  accounts,
  defaultDate,
  initial,
  initialKey,
  canPost,
  canViewVouchers,
  canOpenYears,
  accountsHref,
  hero,
}: {
  companyId: string;
  partyId: string;
  partyName: string;
  accounts: readonly AccountOption[];
  defaultDate: string;
  initial: Direction | null;
  /** The first key, made by the server for this page view (so the markup is the same on both sides). */
  initialKey: string;
  canPost: boolean;
  canViewVouchers: boolean;
  canOpenYears: boolean;
  accountsHref: string;
  hero: ReactNode;
}) {
  const panelId = useId();
  const [open, setOpen] = useState<Direction | null>(initial);
  const [key, setKey] = useState(initialKey);
  const toggle = (direction: Direction) => setOpen((current) => (current === direction ? null : direction));
  const button = (direction: Direction) => (
    <Button
      type="button"
      variant={open === direction ? "default" : "outline"}
      className="h-11 flex-1 sm:h-9 sm:flex-none"
      aria-expanded={open === direction}
      aria-controls={open === direction ? panelId : undefined}
      onClick={() => toggle(direction)}
    >
      <Icon name={direction === "receive" ? "arrow-down" : "arrow-up"} />
      {COPY[direction].submit}
    </Button>
  );
  return (
    <div className="bg-card overflow-hidden rounded-lg border">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4 p-4 sm:p-5">
        {hero}
        <div className="flex w-full items-center gap-2 sm:w-auto">
          {button("receive")}
          {button("pay")}
        </div>
      </div>
      {open ? (
        <div
          id={panelId}
          role="group"
          aria-label={open === "receive" ? `Receive money from ${partyName}` : `Pay money to ${partyName}`}
          className="bg-muted/40 space-y-3 border-t p-4 sm:p-5"
        >
          {accounts.length === 0 ? (
            <Alert variant="info" className="px-3 py-2 text-[13px]">
              There is no cash or bank account yet. Add a ledger under an asset group (for example Cash-in-hand or Bank
              Accounts) in{" "}
              <Link href={accountsHref} className="font-medium underline underline-offset-4">
                Accounts
              </Link>
              , then come back.
            </Alert>
          ) : (
            <MoneyForm
              key={open}
              companyId={companyId}
              direction={open}
              partyId={partyId}
              partyName={partyName}
              accounts={accounts}
              defaultDate={defaultDate}
              canPost={canPost}
              canViewVouchers={canViewVouchers}
              canOpenYears={canOpenYears}
              idempotencyKey={key}
              onDone={() => setKey(crypto.randomUUID())}
            />
          )}
        </div>
      ) : null}
    </div>
  );
}
