"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { FormMessages, INITIAL_FORM } from "../_components/form-ui";
import { createCompanyAction } from "./actions";

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const CONTROL = "h-11 sm:h-10";

export function NewCompanyForm() {
  const [state, action, pending] = useActionState(createCompanyAction, INITIAL_FORM);
  return (
    <form action={action} className="space-y-6" noValidate>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="name" label="Company name">
          <Input id="name" name="name" required maxLength={200} autoComplete="organization" className={CONTROL} />
        </Field>
        <Field id="legalName" label="Legal name (optional)">
          <Input id="legalName" name="legalName" maxLength={200} className={CONTROL} />
        </Field>
      </div>
      <div className="grid gap-5 border-t pt-6 sm:grid-cols-2">
        <Field
          id="fyStartMonth"
          label="Financial year starts in"
          hint="April is the usual choice in India. You confirm the exact dates when you create the first financial year."
        >
          <Select
            id="fyStartMonth"
            name="fyStartMonth"
            defaultValue="4"
            aria-describedby="fyStartMonth-hint"
            className={CONTROL}
          >
            {MONTHS.map((m, i) => (
              <option key={m} value={i + 1}>
                {m}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          id="booksBeginDate"
          label="Books begin on (optional)"
          hint="The date from which you keep books in Khata Grid."
        >
          <Input
            id="booksBeginDate"
            name="booksBeginDate"
            type="date"
            aria-describedby="booksBeginDate-hint"
            className={CONTROL}
          />
        </Field>
      </div>
      <FormMessages state={state} />
      <div className="flex flex-wrap items-center gap-3 border-t pt-5">
        <Button type="submit" size="lg" className="h-11 sm:h-10" disabled={pending}>
          {pending ? "Creating…" : "Create company"}
        </Button>
        <Link href="/companies" className={buttonVariants({ variant: "ghost", size: "lg", className: "h-11 sm:h-10" })}>
          Cancel
        </Link>
      </div>
    </form>
  );
}
