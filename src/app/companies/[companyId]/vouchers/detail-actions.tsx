"use client";

import { useActionState, useId, useState, useTransition, type FormEvent } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FormMessages } from "../../_components/form-ui";
import { createReplacementAction, postDraftAction, reverseVoucherAction } from "./actions";
import { INITIAL_VOUCHER_STATE, type VoucherActionState } from "./entry-model";

/*
 * The actions on a voucher's page. Each is bound to the page's company (a selection hint, re-verified by the database,
 * TIR-003) and to the voucher the person opened (a TARGET, resolved inside the verified company, TIR-004). Hiding a
 * button is convenience: every action re-checks its permission on the server and in the database.
 */

/** "Reverse this voucher": a reason of at least 5 characters and a date (today by default) inside an open year. */
export function ReverseForm({
  companyId,
  voucherId,
  today,
}: {
  companyId: string;
  voucherId: string;
  /** Today's date, "YYYY-MM-DD" (decided on the server so the first render matches). */
  today: string;
}) {
  const uid = useId();
  const [reason, setReason] = useState("");
  const [date, setDate] = useState(today);
  const [state, setState] = useState<VoucherActionState>(INITIAL_VOUCHER_STATE);
  const [pending, startTransition] = useTransition();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (reason.trim().length < 5) {
      setState({ error: "Enter a reason of at least 5 characters." });
      return;
    }
    setState(INITIAL_VOUCHER_STATE);
    startTransition(async () => {
      setState(await reverseVoucherAction(companyId, voucherId, { reason, date }));
    });
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem]">
        <Field
          id={`${uid}-reason`}
          label="Reason for reversal"
          hint="At least 5 characters. It is kept with the reversal for the audit trail."
        >
          <Input
            id={`${uid}-reason`}
            className="h-11 sm:h-9"
            required
            maxLength={500}
            autoComplete="off"
            value={reason}
            aria-describedby={`${uid}-reason-hint`}
            onChange={(event) => setReason(event.target.value)}
          />
        </Field>
        <Field id={`${uid}-date`} label="Reversal date" hint="Must be inside an open financial year.">
          <Input
            id={`${uid}-date`}
            className="h-11 sm:h-9"
            type="date"
            required
            value={date}
            min="2000-01-01"
            max="2100-12-31"
            aria-describedby={`${uid}-date-hint`}
            onChange={(event) => setDate(event.target.value)}
          />
        </Field>
      </div>
      <FormMessages state={state} />
      <Button type="submit" variant="destructive" disabled={pending} className="h-11 sm:h-9">
        {pending ? "Reversing…" : "Reverse this voucher"}
      </Button>
    </form>
  );
}

/** "Create replacement draft": a draft pre-filled from a reversed voucher; it opens for editing. */
export function ReplacementButton({ companyId, voucherId }: { companyId: string; voucherId: string }) {
  const [state, formAction, pending] = useActionState(
    createReplacementAction.bind(null, companyId, voucherId),
    INITIAL_VOUCHER_STATE,
  );
  return (
    <form action={formAction} className="space-y-3">
      <FormMessages state={state} />
      <Button type="submit" disabled={pending} className="h-11 sm:h-9">
        {pending ? "Creating…" : "Create replacement draft"}
      </Button>
    </form>
  );
}

/** "Post this draft": for a person who may post vouchers but not edit them. */
export function PostDraftButton({ companyId, voucherId }: { companyId: string; voucherId: string }) {
  const [state, formAction, pending] = useActionState(
    postDraftAction.bind(null, companyId, voucherId),
    INITIAL_VOUCHER_STATE,
  );
  return (
    <form action={formAction} className="space-y-3">
      <FormMessages state={state} />
      {state.token === "kg_voucher_unbalanced" ? (
        <Alert variant="info">Only someone who can edit drafts can fix the lines.</Alert>
      ) : null}
      <Button type="submit" disabled={pending} className="h-11 sm:h-9">
        {pending ? "Posting…" : "Post this draft"}
      </Button>
    </form>
  );
}
