"use client";

import Link from "next/link";
import { useActionState, useId, useState, type ReactNode } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Field } from "../../_components/form-ui";
import { createPartyAction, markPartyAction, unmarkPartyAction } from "./actions";
import { submitByHand } from "./manual-submit";
import {
  INITIAL_PARTY_FORM,
  type AccountOption,
  type GroupOption,
  type KindValue,
  type PartyFormState,
} from "./party-model";

/*
 * The forms that add a party, mark an existing ledger as one, and take the marker off again. Each is bound to the
 * page's company with `.bind(null, companyId)` (a selection hint, re-verified by the database, tenant-input review
 * TIR-003); no form carries a company, user or role id. The ledger and group a person picks are TARGETS the database
 * resolves inside the verified company (TIR-004). They are shown only to people with `accounts.manage` (the page
 * decides), but hiding a control is convenience: every action re-checks the permission in the database.
 */

const KINDS: { value: KindValue; label: string }[] = [
  { value: "customer", label: "Customer" },
  { value: "supplier", label: "Supplier" },
];

/** 44px controls on a phone, 36px from the tablet width up. */
const CONTROL = "h-11 sm:h-9";

/** The open form: a labelled group of controls with a short title, on a tinted surface. */
export function Panel({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div id={id} role="group" aria-label={label} className="bg-muted/40 space-y-3 rounded-lg border p-3 sm:p-4">
      <p aria-hidden="true" className="text-[13px] font-semibold">
        {label}
      </p>
      {children}
    </div>
  );
}

function Messages({ state, children }: { state: PartyFormState; children?: ReactNode }) {
  return (
    <>
      {state.error ? (
        <Alert variant="error" role="alert" className="px-3 py-2 text-[13px]">
          {state.error}
        </Alert>
      ) : null}
      {state.message ? (
        <Alert variant="success" role="status" className="px-3 py-2 text-[13px]">
          {state.message} {children}
        </Alert>
      ) : null}
    </>
  );
}

/** Customer / Supplier as a radio group: the choice is always visible and never colour alone. */
function KindChoice({
  legend,
  value,
  onChange,
  describedBy,
}: {
  legend: string;
  value: KindValue;
  onChange: (kind: KindValue) => void;
  describedBy?: string;
}) {
  return (
    <fieldset className="space-y-1.5" aria-describedby={describedBy}>
      <legend className="text-sm font-medium">{legend}</legend>
      <div className="flex flex-wrap gap-x-6 gap-y-1 sm:h-9 sm:items-center">
        {KINDS.map((k) => (
          <label key={k.value} className="inline-flex min-h-11 items-center gap-2 text-sm sm:min-h-0">
            <input
              type="radio"
              name="kind"
              value={k.value}
              checked={value === k.value}
              onChange={() => onChange(k.value)}
              className="accent-primary focus-visible:ring-ring size-4 outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
            />
            {k.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** A new customer or supplier: a new ledger in the chosen group, marked as a party, in one step. */
export function AddPartyForm({
  companyId,
  groups,
  defaultGroups,
  onClose,
}: {
  companyId: string;
  groups: readonly GroupOption[];
  defaultGroups: Readonly<Record<KindValue, string | null>>;
  onClose: () => void;
}) {
  const uid = useId();
  const [state, formAction, pending] = useActionState(createPartyAction.bind(null, companyId), INITIAL_PARTY_FORM);
  const [kind, setKind] = useState<KindValue>("customer");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [description, setDescription] = useState("");
  const [groupId, setGroupId] = useState(defaultGroups.customer ?? "");
  // Until the person chooses a group themselves, changing the type moves the group to that type's usual one.
  const [groupChosen, setGroupChosen] = useState(false);
  // After a success the next party starts empty (type and group stay); a refusal keeps everything typed. Derived while
  // rendering, from the new result, rather than in an effect.
  const [seen, setSeen] = useState(state);
  if (seen !== state) {
    setSeen(state);
    if (state.createdId) {
      setName("");
      setCode("");
      setDescription("");
    }
  }
  function chooseKind(next: KindValue) {
    setKind(next);
    if (!groupChosen) setGroupId(defaultGroups[next] ?? "");
  }
  return (
    <form action={formAction} onSubmit={submitByHand(formAction)} className="space-y-3" noValidate>
      <div className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.4fr)_minmax(0,0.8fr)]">
        <KindChoice legend="Type" value={kind} onChange={chooseKind} />
        <Field id={`${uid}-name`} label="Name">
          <Input
            id={`${uid}-name`}
            name="name"
            required
            maxLength={100}
            autoComplete="off"
            value={name}
            onChange={(event) => setName(event.target.value)}
            className={CONTROL}
          />
        </Field>
        <Field
          id={`${uid}-code`}
          label="Code (optional)"
          hint="For example C-001: up to 20 letters, digits, dots, dashes or slashes."
        >
          <Input
            id={`${uid}-code`}
            name="code"
            maxLength={20}
            autoComplete="off"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            aria-describedby={`${uid}-code-hint`}
            className={CONTROL}
          />
        </Field>
      </div>
      <div className="grid items-start gap-3 sm:grid-cols-2">
        <Field
          id={`${uid}-group`}
          label="Group"
          hint="Where does this belong in your books? Customers usually go under Sundry Debtors and suppliers under Sundry Creditors."
        >
          <Select
            id={`${uid}-group`}
            name="groupId"
            value={groupId}
            onChange={(event) => {
              setGroupId(event.target.value);
              setGroupChosen(true);
            }}
            aria-describedby={`${uid}-group-hint`}
            className={CONTROL}
          >
            <option value="">Choose a group…</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field id={`${uid}-description`} label="Description (optional)">
          <Input
            id={`${uid}-description`}
            name="description"
            maxLength={200}
            autoComplete="off"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            className={CONTROL}
          />
        </Field>
      </div>
      <Messages state={state}>
        {state.createdId ? (
          <Link
            href={`/companies/${companyId}/parties/${state.createdId}`}
            className="font-medium underline underline-offset-4"
          >
            Open it
          </Link>
        ) : null}
      </Messages>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={pending} className={CONTROL}>
          {pending ? "Saving…" : "Save party"}
        </Button>
        <Button type="button" variant="ghost" onClick={onClose} className={CONTROL}>
          {state.message ? "Close" : "Cancel"}
        </Button>
      </div>
    </form>
  );
}

/** Turns a ledger that already exists (for example one under Sundry Debtors) into a customer or a supplier. */
export function MarkPartyForm({
  companyId,
  ledgers,
  onClose,
}: {
  companyId: string;
  ledgers: readonly AccountOption[];
  onClose: () => void;
}) {
  const uid = useId();
  const [state, formAction, pending] = useActionState(markPartyAction.bind(null, companyId), INITIAL_PARTY_FORM);
  const [kind, setKind] = useState<KindValue>("customer");
  const [ledgerId, setLedgerId] = useState("");
  const [seen, setSeen] = useState(state);
  if (seen !== state) {
    setSeen(state);
    if (state.message) setLedgerId(""); // marked: that ledger leaves the list, so the next choice starts empty
  }
  return (
    <form action={formAction} onSubmit={submitByHand(formAction)} className="space-y-3" noValidate>
      <div className="grid items-start gap-3 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Field
          id={`${uid}-ledger`}
          label="Ledger"
          hint="Marking a ledger only adds the label: its balance and postings stay exactly as they are."
        >
          <Select
            id={`${uid}-ledger`}
            name="ledgerId"
            value={ledgerId}
            onChange={(event) => setLedgerId(event.target.value)}
            aria-describedby={`${uid}-ledger-hint`}
            className={CONTROL}
          >
            <option value="">Choose a ledger…</option>
            {ledgers.map((l) => (
              <option key={l.id} value={l.id}>
                {l.hint ? `${l.label} (${l.hint})` : l.label}
              </option>
            ))}
          </Select>
        </Field>
        <KindChoice legend="Mark it as" value={kind} onChange={setKind} />
      </div>
      <Messages state={state} />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={pending} className={CONTROL}>
          {pending ? "Saving…" : "Mark as party"}
        </Button>
        <Button type="button" variant="ghost" onClick={onClose} className={CONTROL}>
          {state.message ? "Close" : "Cancel"}
        </Button>
      </div>
    </form>
  );
}

/** On a party's page: take the marker off. The ledger, its balance and its postings are not touched. */
export function UnmarkPartyForm({ companyId, ledgerId }: { companyId: string; ledgerId: string }) {
  const noteId = useId();
  const [state, formAction, pending] = useActionState(unmarkPartyAction.bind(null, companyId), INITIAL_PARTY_FORM);
  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="ledgerId" value={ledgerId} />
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="max-w-2xl space-y-0.5">
          <h2 className="text-[15px] font-semibold">Customer or supplier label</h2>
          <p id={noteId} className="text-muted-foreground text-[13px]">
            This only removes the customer or supplier label. The ledger, its balance and everything posted to it stay
            exactly as they are, and you can mark it again later.
          </p>
        </div>
        <Button type="submit" variant="outline" disabled={pending} aria-describedby={noteId} className={CONTROL}>
          {pending ? "Saving…" : "Unmark as party"}
        </Button>
      </div>
      <Messages state={state} />
    </form>
  );
}
