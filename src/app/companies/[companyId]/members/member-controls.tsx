"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { FormMessages, INITIAL_FORM, Field, type FormState } from "../../_components/form-ui";
import { changeRoleAction, inviteAction, revokeInvitationAction, setStatusAction } from "./actions";

export interface RoleOption {
  id: string;
  name: string;
}

/** Result of a row action, shown under the controls; renders nothing (no empty gap) until there is something to say. */
function RowMessages({ state }: { state: FormState }) {
  if (!state.error && !state.message) return null;
  return (
    <div className="max-w-64 text-left text-[13px] whitespace-normal">
      <FormMessages state={state} />
    </div>
  );
}

export function RoleSelect({
  companyId,
  memberUserId,
  currentRoleId,
  roles,
  memberLabel,
}: {
  companyId: string;
  memberUserId: string;
  currentRoleId: string | null;
  roles: RoleOption[];
  memberLabel: string;
}) {
  const [state, action, pending] = useActionState(changeRoleAction.bind(null, companyId), INITIAL_FORM);
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="memberUserId" value={memberUserId} />
      <div className="flex items-center gap-2">
        <label htmlFor={`role-${memberUserId}`} className="sr-only">
          Role of {memberLabel}
        </label>
        <Select
          id={`role-${memberUserId}`}
          name="roleId"
          defaultValue={currentRoleId ?? ""}
          className="h-11 w-36 min-w-0 text-[13px] sm:h-9"
        >
          {roles.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </Select>
        <Button
          type="submit"
          size="sm"
          variant="outline"
          className="h-11 shrink-0 sm:h-9"
          disabled={pending}
          aria-label={`Change role of ${memberLabel}`}
        >
          Change
        </Button>
      </div>
      <RowMessages state={state} />
    </form>
  );
}

export function StatusButton({
  companyId,
  memberUserId,
  to,
  memberLabel,
}: {
  companyId: string;
  memberUserId: string;
  to: "active" | "suspended";
  memberLabel: string;
}) {
  const [state, action, pending] = useActionState(setStatusAction.bind(null, companyId), INITIAL_FORM);
  const verb = to === "suspended" ? "Suspend" : "Reactivate";
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="memberUserId" value={memberUserId} />
      <input type="hidden" name="status" value={to} />
      <div>
        {/* The visible word is short; the accessible name still says who it applies to. */}
        <Button
          type="submit"
          size="sm"
          variant="outline"
          className="h-11 sm:h-9"
          disabled={pending}
          aria-label={`${verb} ${memberLabel}`}
        >
          {verb}
        </Button>
      </div>
      <RowMessages state={state} />
    </form>
  );
}

export function InviteForm({ companyId, roles }: { companyId: string; roles: RoleOption[] }) {
  const [state, action, pending] = useActionState(inviteAction.bind(null, companyId), INITIAL_FORM);
  return (
    <form action={action} className="space-y-5" noValidate>
      <Field id="invite-email" label="E-mail address">
        <Input id="invite-email" name="email" type="email" required autoComplete="off" />
      </Field>
      <Field id="invite-role" label="Role">
        <Select id="invite-role" name="roleId">
          {roles.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </Select>
      </Field>
      <FormMessages state={state} />
      {state.link ? (
        <div className="bg-muted/50 space-y-2 rounded-lg border p-4" data-testid="invitation-link-box">
          <label htmlFor="invite-link" className="block text-sm font-medium">
            One-time invitation link
          </label>
          <Input
            id="invite-link"
            readOnly
            value={state.link}
            className="font-mono text-xs"
            onFocus={(e) => e.currentTarget.select()}
          />
          <p className="text-muted-foreground text-xs">
            Shown once and never stored: if you lose it, revoke the invitation and create a new one. Send it only to the
            invited person; it works only when they sign in with this e-mail address.
          </p>
        </div>
      ) : null}
      <Button type="submit" disabled={pending}>
        {pending ? "Creating…" : "Create invitation"}
      </Button>
    </form>
  );
}

export function RevokeButton({
  companyId,
  invitationId,
  email,
}: {
  companyId: string;
  invitationId: string;
  email: string;
}) {
  const [state, action, pending] = useActionState(revokeInvitationAction.bind(null, companyId), INITIAL_FORM);
  return (
    <form action={action} className="flex flex-col items-start gap-2 sm:items-end">
      <input type="hidden" name="invitationId" value={invitationId} />
      <Button
        type="submit"
        size="sm"
        variant="destructive"
        className="h-11 sm:h-9"
        disabled={pending}
        aria-label={`Revoke invitation for ${email}`}
      >
        Revoke
      </Button>
      <RowMessages state={state} />
    </form>
  );
}
