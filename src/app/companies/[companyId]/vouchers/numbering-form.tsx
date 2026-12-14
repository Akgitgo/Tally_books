"use client";

import { useId, useState, useTransition, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormMessages } from "../../_components/form-ui";
import { setNumberFormatAction } from "./actions";
import { exampleNumber, INITIAL_VOUCHER_STATE, type VoucherActionState } from "./entry-model";

/** One grid for the header and every row, so the columns line up from `sm` up (below that the fields stack). */
const GRID = "sm:grid sm:grid-cols-[6rem_8rem_8rem_minmax(0,1fr)_auto] sm:items-center sm:gap-x-4";

/** Column captions for the rows below. Decorative: every field in a row has its own (visually hidden) label. */
export function NumberingHeader() {
  return (
    <div aria-hidden="true" className={`text-muted-foreground hidden h-9 text-xs font-medium ${GRID}`}>
      <span>Voucher type</span>
      <span>Prefix</span>
      <span>Minimum digits</span>
      <span>First number</span>
      <span className="w-16" />
    </div>
  );
}

/**
 * The numbering of ONE voucher type: a prefix and a minimum number of digits. PROVISIONAL (CA-07): the page says so.
 * Bound to the page's company (a selection hint, re-verified by the database, TIR-003); the database function needs
 * `company.update`. A change applies to numbers given from now on; numbers already given never change.
 */
export function NumberingRow({
  companyId,
  type,
  label,
  prefix,
  minDigits,
}: {
  companyId: string;
  type: string;
  label: string;
  prefix: string;
  minDigits: number;
}) {
  const uid = useId();
  const [prefixText, setPrefixText] = useState(prefix);
  const [digitsText, setDigitsText] = useState(String(minDigits));
  const [state, setState] = useState<VoucherActionState>(INITIAL_VOUCHER_STATE);
  const [pending, startTransition] = useTransition();
  const example = exampleNumber(prefixText, digitsText);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (example === null) {
      setState({
        error: "A prefix is up to 10 letters, digits, slashes, dashes or underscores; digits is 1 to 10.",
      });
      return;
    }
    setState(INITIAL_VOUCHER_STATE);
    startTransition(async () => {
      setState(await setNumberFormatAction(companyId, { type, prefix: prefixText, minDigits: digitsText }));
    });
  }

  return (
    <form onSubmit={onSubmit} noValidate aria-label={`${label} numbering`} className="space-y-2 py-3">
      <div className={`grid grid-cols-2 items-end gap-3 ${GRID}`}>
        <p className="col-span-2 text-[13px] font-medium sm:col-span-1">{label}</p>
        <div className="space-y-1 sm:space-y-0">
          <label htmlFor={`${uid}-prefix`} className="block text-xs font-medium sm:sr-only">
            Prefix<span className="sr-only"> for {label.toLowerCase()}</span>
          </label>
          <Input
            id={`${uid}-prefix`}
            value={prefixText}
            maxLength={10}
            autoComplete="off"
            spellCheck={false}
            placeholder="none"
            className="h-11 sm:h-9"
            onChange={(event) => {
              setPrefixText(event.target.value);
              setState(INITIAL_VOUCHER_STATE);
            }}
          />
        </div>
        <div className="space-y-1 sm:space-y-0">
          <label htmlFor={`${uid}-digits`} className="block text-xs font-medium sm:sr-only">
            Minimum digits<span className="sr-only"> for {label.toLowerCase()}</span>
          </label>
          <Input
            id={`${uid}-digits`}
            value={digitsText}
            inputMode="numeric"
            maxLength={2}
            autoComplete="off"
            className="h-11 sm:h-9"
            onChange={(event) => {
              setDigitsText(event.target.value);
              setState(INITIAL_VOUCHER_STATE);
            }}
          />
        </div>
        <p className="text-muted-foreground text-xs sm:col-span-1">
          First number: <span className="text-foreground font-medium tabular-nums">{example ?? "not valid"}</span>
        </p>
        <Button
          type="submit"
          size="sm"
          variant="outline"
          disabled={pending}
          aria-label={`Save ${label.toLowerCase()} numbering`}
          className="h-11 w-full sm:col-span-1 sm:h-9 sm:w-auto"
        >
          {pending ? "Saving…" : "Save"}
        </Button>
      </div>
      <FormMessages state={state} />
    </form>
  );
}
