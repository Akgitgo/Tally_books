"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { FormMessages, INITIAL_FORM } from "../../../../_components/form-ui";
import { lockYearAction } from "./actions";

/**
 * The one button of the year-end page. It is enabled only when every check passes (the server checks again), and the
 * page keeps this component mounted after a successful lock so the confirmation stays on screen.
 */
export function LockYearForm({
  companyId,
  yearId,
  canLock,
  locked,
}: {
  companyId: string;
  yearId: string;
  canLock: boolean;
  locked: boolean;
}) {
  const [state, action, pending] = useActionState(lockYearAction.bind(null, companyId, yearId), INITIAL_FORM);
  return (
    <form action={action} className="space-y-3">
      {locked ? (
        <p className="text-[13px]">This year is locked. No voucher can be posted into it until it is re-opened.</p>
      ) : (
        <>
          <Button type="submit" disabled={!canLock || pending} aria-describedby="lock-help" className="h-11 sm:h-9">
            {pending ? "Locking…" : "Lock this year"}
          </Button>
          <p id="lock-help" className="text-muted-foreground text-[13px]">
            {canLock
              ? "Every check is done. Locking stops new vouchers from being posted into this year."
              : "The button is available when every check above is done."}
          </p>
        </>
      )}
      <FormMessages state={state} />
    </form>
  );
}
