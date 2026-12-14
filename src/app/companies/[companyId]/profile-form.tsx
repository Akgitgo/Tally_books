"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FormMessages, INITIAL_FORM } from "../_components/form-ui";
import { updateProfileAction } from "./actions";

export function ProfileForm({ companyId, name, legalName }: { companyId: string; name: string; legalName: string }) {
  const [state, action, pending] = useActionState(updateProfileAction.bind(null, companyId), INITIAL_FORM);
  return (
    <form action={action} className="space-y-5" noValidate>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="profile-name" label="Company name">
          <Input id="profile-name" name="name" defaultValue={name} required maxLength={200} />
        </Field>
        <Field id="profile-legal" label="Legal name">
          <Input id="profile-legal" name="legalName" defaultValue={legalName} maxLength={200} />
        </Field>
      </div>
      <FormMessages state={state} />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save profile"}
        </Button>
      </div>
    </form>
  );
}
