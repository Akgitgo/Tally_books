"use client";

import { useActionState, useId, type ReactNode } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Field } from "../../_components/form-ui";
import {
  applyStarterChartAction,
  createGroupAction,
  createLedgerAction,
  updateGroupAction,
  updateLedgerAction,
} from "./actions";
import { useChart } from "./chart-context";
import { descendantIds, groupChoices, INITIAL_CHART_FORM, type ChartFormState, type GroupOption } from "./chart-model";

/*
 * The forms of the chart of accounts. Each is bound to the page's company with `.bind(null, companyId)` (a selection
 * hint, re-verified by the database, tenant-input review TIR-003); no form carries a company, user or role id. Ids of
 * the group or ledger being edited are TARGETS the database resolves inside the verified company.
 */

type ChartAction = (companyId: string, previous: ChartFormState, formData: FormData) => Promise<ChartFormState>;

/** 44px controls on a phone, 36px from the tablet width up. */
const CONTROL = "h-11 sm:h-9";

/**
 * Binds an action to the company. With `announce`, a success is also shown at the top of the page: used by the forms
 * that disappear when they succeed (the chart stops being empty), which would otherwise take their message with them.
 */
function useBound(action: ChartAction, companyId: string, announce: boolean) {
  const { flash } = useChart();
  if (!announce) return action.bind(null, companyId);
  return async (previous: ChartFormState, formData: FormData): Promise<ChartFormState> => {
    const next = await action(companyId, previous, formData);
    if (next.message) flash(next.message);
    return next;
  };
}

/** A form's refusal (role="alert") or confirmation (role="status"), compact. */
function FormResult({ state }: { state: ChartFormState }) {
  return (
    <>
      {state.error ? (
        <Alert variant="error" role="alert" className="px-3 py-2 text-[13px]">
          {state.error}
        </Alert>
      ) : null}
      {state.message ? (
        <Alert variant="success" role="status" className="px-3 py-2 text-[13px]">
          {state.message}
        </Alert>
      ) : null}
    </>
  );
}

const optionLabel = (g: GroupOption) => (g.isActive ? g.label : `${g.label} (inactive)`);

function GroupSelect({
  id,
  name,
  defaultValue,
  choices,
  placeholder,
  hintId,
}: {
  id: string;
  name: "parentId" | "groupId";
  defaultValue: string;
  choices: readonly GroupOption[];
  placeholder: string;
  hintId: string;
}) {
  return (
    <Select id={id} name={name} defaultValue={defaultValue} aria-describedby={hintId} className={CONTROL}>
      <option value="">{placeholder}</option>
      {choices.map((g) => (
        <option key={g.id} value={g.id}>
          {optionLabel(g)}
        </option>
      ))}
    </Select>
  );
}

function FormButtons({
  pending,
  state,
  label,
  onClose,
}: {
  pending: boolean;
  state: ChartFormState;
  label: string;
  onClose?: () => void;
}) {
  return (
    <>
      <FormResult state={state} />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={pending} className={CONTROL}>
          {pending ? "Saving…" : label}
        </Button>
        {onClose ? (
          <Button type="button" variant="ghost" onClick={onClose} className={CONTROL}>
            {state.message ? "Close" : "Cancel"}
          </Button>
        ) : null}
      </div>
    </>
  );
}

/** The fields shared by the new-ledger and edit-ledger forms. */
function LedgerFields({
  uid,
  group,
  name,
  code,
  description,
}: {
  uid: string;
  group: ReactNode;
  name: string;
  code: string;
  description: string;
}) {
  return (
    <div className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1.2fr)_minmax(0,0.7fr)_minmax(0,1.2fr)]">
      {group}
      <Field id={`${uid}-name`} label="Ledger name">
        <Input
          id={`${uid}-name`}
          name="name"
          required
          maxLength={100}
          autoComplete="off"
          defaultValue={name}
          className={CONTROL}
        />
      </Field>
      <Field
        id={`${uid}-code`}
        label="Code (optional)"
        hint="For example 1001 or BANK-01: up to 20 letters, digits, dots, dashes or slashes."
      >
        <Input
          id={`${uid}-code`}
          name="code"
          maxLength={20}
          autoComplete="off"
          defaultValue={code}
          aria-describedby={`${uid}-code-hint`}
          className={CONTROL}
        />
      </Field>
      <Field id={`${uid}-description`} label="Description (optional)">
        <Input
          id={`${uid}-description`}
          name="description"
          maxLength={200}
          autoComplete="off"
          defaultValue={description}
          className={CONTROL}
        />
      </Field>
    </div>
  );
}

/** A new group: top level (a class must be chosen) or under `parentId` (it takes the parent's class). */
export function NewGroupForm({
  companyId,
  parentId,
  onClose,
  announce = false,
}: {
  companyId: string;
  parentId: string | null;
  onClose?: () => void;
  announce?: boolean;
}) {
  const { groups, natures } = useChart();
  const uid = useId();
  const [state, formAction, pending] = useActionState(
    useBound(createGroupAction, companyId, announce),
    INITIAL_CHART_FORM,
  );
  const parent = parentId ? groups.find((g) => g.id === parentId) : undefined;
  const parentClass = natures.find((n) => n.value === parent?.nature)?.label;
  return (
    <form action={formAction} className="space-y-3" noValidate>
      {parentId ? <input type="hidden" name="parentId" value={parentId} /> : null}
      <div className="grid items-start gap-3 sm:grid-cols-2">
        <Field id={`${uid}-name`} label="Group name">
          <Input
            id={`${uid}-name`}
            name="name"
            required
            maxLength={100}
            autoComplete="off"
            defaultValue={state.values?.name ?? ""}
            className={CONTROL}
          />
        </Field>
        {parentId ? (
          <p className="text-muted-foreground text-[13px] sm:pt-6">
            Class: <span className="text-foreground font-medium">{parentClass ?? "same as the group above"}</span>. A
            sub-group always has the same class as the group it is in.
          </p>
        ) : (
          <Field
            id={`${uid}-nature`}
            label="Class"
            hint="Assets: what you own or are owed. Liabilities: what you owe. Income: what you earn. Expenses: what you spend."
          >
            <Select
              id={`${uid}-nature`}
              name="nature"
              defaultValue={state.values?.nature ?? ""}
              aria-describedby={`${uid}-nature-hint`}
              className={CONTROL}
            >
              <option value="">Choose a class…</option>
              {natures.map((n) => (
                <option key={n.value} value={n.value}>
                  {n.label}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </div>
      <FormButtons pending={pending} state={state} label="Create group" onClose={onClose} />
    </form>
  );
}

/** Rename a group and/or move it. Only groups of the same class are offered, never itself or what is inside it. */
export function EditGroupForm({
  companyId,
  groupId,
  onClose,
}: {
  companyId: string;
  groupId: string;
  onClose: () => void;
}) {
  const { groups, natures } = useChart();
  const uid = useId();
  const [state, formAction, pending] = useActionState(updateGroupAction.bind(null, companyId), INITIAL_CHART_FORM);
  const group = groups.find((g) => g.id === groupId);
  if (!group) return null;
  const exclude = new Set([group.id, ...descendantIds(groups, group.id)]);
  const choices = groupChoices(groups, { nature: group.nature, exclude, keep: group.parentId });
  const className = natures.find((n) => n.value === group.nature)?.label ?? "";
  return (
    <form action={formAction} className="space-y-3" noValidate>
      <input type="hidden" name="id" value={group.id} />
      <div className="grid items-start gap-3 sm:grid-cols-2">
        <Field id={`${uid}-name`} label="Group name">
          <Input
            id={`${uid}-name`}
            name="name"
            required
            maxLength={100}
            autoComplete="off"
            defaultValue={state.values?.name ?? group.name}
            className={CONTROL}
          />
        </Field>
        <Field
          id={`${uid}-parent`}
          label="Move to"
          hint={`Leave it where it is, or choose another ${className} group to move it under. Its class (${className}) cannot be changed.`}
        >
          <GroupSelect
            id={`${uid}-parent`}
            name="parentId"
            defaultValue={state.values?.parentId ?? group.parentId ?? ""}
            choices={choices}
            placeholder="No parent group (top level)"
            hintId={`${uid}-parent-hint`}
          />
        </Field>
      </div>
      <FormButtons pending={pending} state={state} label="Save changes" onClose={onClose} />
    </form>
  );
}

/** A new ledger; `defaultGroupId` pre-selects the group it was started from. */
export function NewLedgerForm({
  companyId,
  defaultGroupId,
  onClose,
}: {
  companyId: string;
  defaultGroupId: string | null;
  onClose?: () => void;
}) {
  const { groups } = useChart();
  const uid = useId();
  const [state, formAction, pending] = useActionState(createLedgerAction.bind(null, companyId), INITIAL_CHART_FORM);
  return (
    <form action={formAction} className="space-y-3" noValidate>
      <LedgerFields
        uid={uid}
        name={state.values?.name ?? ""}
        code={state.values?.code ?? ""}
        description={state.values?.description ?? ""}
        group={
          <Field id={`${uid}-group`} label="Group" hint="Where does this belong? Only active groups are listed.">
            <GroupSelect
              id={`${uid}-group`}
              name="groupId"
              defaultValue={state.values?.groupId ?? defaultGroupId ?? ""}
              choices={groupChoices(groups)}
              placeholder="Choose a group…"
              hintId={`${uid}-group-hint`}
            />
          </Field>
        }
      />
      <FormButtons pending={pending} state={state} label="Create ledger" onClose={onClose} />
    </form>
  );
}

export interface LedgerFieldValues {
  id: string;
  groupId: string;
  name: string;
  code: string | null;
  description: string | null;
}

/** Edit a ledger: name, code, description and the group it is in (only groups of the same class are offered). */
export function EditLedgerForm({
  companyId,
  ledger,
  onClose,
}: {
  companyId: string;
  ledger: LedgerFieldValues;
  onClose: () => void;
}) {
  const { groups } = useChart();
  const uid = useId();
  const [state, formAction, pending] = useActionState(updateLedgerAction.bind(null, companyId), INITIAL_CHART_FORM);
  const current = groups.find((g) => g.id === ledger.groupId);
  const choices = groupChoices(groups, { nature: current?.nature, keep: ledger.groupId });
  return (
    <form action={formAction} className="space-y-3" noValidate>
      <input type="hidden" name="id" value={ledger.id} />
      <LedgerFields
        uid={uid}
        name={state.values?.name ?? ledger.name}
        code={state.values?.code ?? ledger.code ?? ""}
        description={state.values?.description ?? ledger.description ?? ""}
        group={
          <Field
            id={`${uid}-group`}
            label="Group"
            hint="Where does this belong? A ledger can only move to a group of the same class."
          >
            <GroupSelect
              id={`${uid}-group`}
              name="groupId"
              defaultValue={state.values?.groupId ?? ledger.groupId}
              choices={choices}
              placeholder="Choose a group…"
              hintId={`${uid}-group-hint`}
            />
          </Field>
        }
      />
      <FormButtons pending={pending} state={state} label="Save changes" onClose={onClose} />
    </form>
  );
}

/** "Load the starter chart": a form of one button. Its success is announced at the top of the page (see useBound).
 *  `noteId` is the id of the visible PROVISIONAL notice next to it, so the button's description repeats it. */
export function StarterChartForm({ companyId, noteId }: { companyId: string; noteId: string }) {
  const [state, formAction, pending] = useActionState(
    useBound(applyStarterChartAction, companyId, true),
    INITIAL_CHART_FORM,
  );
  return (
    <form action={formAction} className="space-y-3">
      <FormResult state={state} />
      <Button type="submit" disabled={pending} aria-describedby={noteId} className={CONTROL}>
        {pending ? "Loading…" : "Load the starter chart"}
      </Button>
    </form>
  );
}
