"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PERMISSIONS, PERMISSION_LABELS, type Permission } from "@/lib/permissions";
import { Field, FormMessages, INITIAL_FORM } from "../../_components/form-ui";
import { createRoleAction, updateRoleAction } from "./actions";

/** Create (roleId undefined) or edit a COMPANY role. Only permissions the viewer holds are offered; the database
 *  refuses the rest anyway (no escalation). */
export function RoleForm({
  companyId,
  roleId,
  name,
  selected,
  offered,
}: {
  companyId: string;
  roleId?: string;
  name: string;
  selected: readonly Permission[];
  offered: readonly Permission[];
}) {
  const action = roleId ? updateRoleAction : createRoleAction;
  const [state, formAction, pending] = useActionState(action.bind(null, companyId), INITIAL_FORM);
  const idp = roleId ?? "new";
  return (
    <form action={formAction} className="space-y-5" noValidate>
      {roleId ? <input type="hidden" name="roleId" value={roleId} /> : null}
      <div className="max-w-md">
        <Field id={`role-name-${idp}`} label="Role name">
          <Input id={`role-name-${idp}`} name="name" defaultValue={name} required maxLength={60} />
        </Field>
      </div>
      {/* `@container` lets the checklist use two columns only when the form itself is wide enough. */}
      <fieldset className="@container min-w-0 space-y-2">
        <legend className="text-sm font-medium">Permissions</legend>
        <div className="grid gap-2 @lg:grid-cols-2">
          {PERMISSIONS.filter((p) => offered.includes(p)).map((p) => (
            <label
              key={p}
              className="hover:bg-muted/60 has-checked:border-primary/40 has-checked:bg-accent has-focus-visible:ring-ring flex min-h-10 cursor-pointer items-start gap-3 rounded-lg border px-3 py-2 text-sm transition-colors has-focus-visible:ring-2"
            >
              <input
                type="checkbox"
                name="permissions"
                value={p}
                defaultChecked={selected.includes(p)}
                className="accent-primary mt-0.5 size-4 shrink-0"
              />
              <span className="min-w-0">{PERMISSION_LABELS[p]}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <FormMessages state={state} />
      <Button type="submit" disabled={pending}>
        {roleId ? "Save role" : "Create role"}
      </Button>
    </form>
  );
}
