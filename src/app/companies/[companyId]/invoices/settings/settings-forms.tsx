"use client";

import { useId, useState, useTransition, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { Field, FormMessages } from "../../../_components/form-ui";
import { createRoundOffLedgerAction, setRoundOffLedgerAction } from "../actions";
import { INITIAL_INVOICE_STATE, type InvoiceActionState } from "../invoice-model";

/*
 * The Round Off ledger forms. Each is bound to the page's company (a selection hint, re-verified by the database, TIR-003);
 * the ledger and the group are rows the person picked from lists of their own company (TIR-004), resolved inside the
 * verified company by the database function, which also re-checks `company.update` (and `accounts.manage` to create).
 * Hiding a form is convenience, never security.
 */

/** Choose an existing active ledger as the company's Round Off ledger. */
export function ChooseRoundOffForm({
  companyId,
  ledgers,
  currentId,
}: {
  companyId: string;
  ledgers: { id: string; label: string }[];
  currentId: string;
}) {
  const uid = useId();
  const [ledgerId, setLedgerId] = useState(currentId);
  const [state, setState] = useState<InvoiceActionState>(INITIAL_INVOICE_STATE);
  const [pending, startTransition] = useTransition();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (ledgerId === "") {
      setState({ error: "Choose a ledger from the list." });
      return;
    }
    setState(INITIAL_INVOICE_STATE);
    startTransition(async () => {
      setState(await setRoundOffLedgerAction(companyId, { ledgerId }));
    });
  }

  return (
    <form onSubmit={onSubmit} noValidate aria-label="Choose the Round Off ledger" className="space-y-3">
      <div className="max-w-xl">
        <Field
          id={`${uid}-ledger`}
          label="Round Off ledger"
          hint="Any active ledger of this company. Nothing is imposed."
        >
          <Select
            id={`${uid}-ledger`}
            className="h-11 sm:h-9"
            value={ledgerId}
            aria-describedby={`${uid}-ledger-hint`}
            onChange={(event) => {
              setLedgerId(event.target.value);
              setState(INITIAL_INVOICE_STATE);
            }}
          >
            <option value="">Choose a ledger</option>
            {ledgers.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <FormMessages state={state} />
      <Button type="submit" variant="outline" disabled={pending} className="h-11 sm:h-9">
        {pending ? "Saving…" : "Use this ledger"}
      </Button>
    </form>
  );
}

/** Create a ledger named "Round Off" in a group the person picks, and make it the company's Round Off ledger. */
export function CreateRoundOffForm({
  companyId,
  groups,
  suggestedName,
}: {
  companyId: string;
  groups: { id: string; label: string }[];
  suggestedName: string;
}) {
  const uid = useId();
  const [groupId, setGroupId] = useState("");
  const [state, setState] = useState<InvoiceActionState>(INITIAL_INVOICE_STATE);
  const [pending, startTransition] = useTransition();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (groupId === "") {
      setState({ error: "Choose the group the ledger belongs to." });
      return;
    }
    setState(INITIAL_INVOICE_STATE);
    startTransition(async () => {
      setState(await createRoundOffLedgerAction(companyId, { groupId }));
    });
  }

  return (
    <form onSubmit={onSubmit} noValidate aria-label="Create the Round Off ledger" className="space-y-3">
      <div className="max-w-xl">
        <Field
          id={`${uid}-group`}
          label="Group for the new ledger"
          hint={`A ledger named "${suggestedName}" is created in the group you choose. The group decides where it appears in your reports, so choose what your Chartered Accountant advises.`}
        >
          <Select
            id={`${uid}-group`}
            className="h-11 sm:h-9"
            value={groupId}
            aria-describedby={`${uid}-group-hint`}
            onChange={(event) => {
              setGroupId(event.target.value);
              setState(INITIAL_INVOICE_STATE);
            }}
          >
            <option value="">Choose a group</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <FormMessages state={state} />
      <Button type="submit" disabled={pending} className="h-11 sm:h-9">
        {pending ? "Creating…" : `Create ${suggestedName} ledger`}
      </Button>
    </form>
  );
}
