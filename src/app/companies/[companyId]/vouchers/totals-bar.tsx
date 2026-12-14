"use client";

import type { ReactNode } from "react";
import { Icon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { formatInr } from "@/lib/money";
import type { Totals } from "./entry-model";

/**
 * The live totals of the voucher, kept in view at the bottom of the screen while the lines are typed: Debit total,
 * Credit total and Difference (exact: `Money`, never a JavaScript number), a Balanced / Not balanced chip that is an
 * icon AND words (never colour alone), and the form's buttons on the right.
 *
 * The chip is a polite live region: its words change only when the state flips (they never contain the amounts, which
 * change with every keystroke), so it does not chatter while someone types.
 */
export function TotalsBar({ totals, actions }: { totals: Totals; actions?: ReactNode }) {
  const empty = totals.filledLines === 0 && totals.invalidRows.length === 0;
  const state = totals.balanced ? "balanced" : empty ? "empty" : "unbalanced";
  const explanation =
    totals.invalidRows.length > 0
      ? `Fix the amount${totals.invalidRows.length === 1 ? "" : "s"} on line${totals.invalidRows.length === 1 ? "" : "s"} ${totals.invalidRows.join(", ")}.`
      : totals.higher === "debit"
        ? "Debits are higher than credits."
        : totals.higher === "credit"
          ? "Credits are higher than debits."
          : totals.filledLines < 2
            ? "A voucher needs at least two lines."
            : "";
  return (
    <div className="bg-card flex flex-wrap items-center justify-between gap-x-6 gap-y-2.5 rounded-lg border px-3 py-2.5 shadow-xs sm:px-4">
      <div role="group" aria-label="Voucher totals" className="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-2">
        <dl className="flex flex-wrap gap-x-6 gap-y-1">
          <Total label="Debit total" testId="debit-total" value={formatInr(totals.debit, { symbol: true })} />
          <Total label="Credit total" testId="credit-total" value={formatInr(totals.credit, { symbol: true })} />
          <Total
            label="Difference"
            testId="difference"
            value={formatInr(totals.difference, { symbol: true })}
            emphasis={state === "unbalanced"}
          />
        </dl>
        <p role="status" className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-sm">
          {state === "balanced" ? (
            <Badge variant="success">
              <Icon name="check" className="size-3" /> Balanced
            </Badge>
          ) : state === "empty" ? (
            <Badge variant="neutral">
              <Icon name="info" className="size-3" /> Nothing entered yet
            </Badge>
          ) : (
            <Badge variant="warning">
              <Icon name="alert" className="size-3" /> Not balanced
            </Badge>
          )}
          {explanation ? <span className="text-muted-foreground text-xs">{explanation}</span> : null}
        </p>
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

function Total({
  label,
  value,
  testId,
  emphasis,
}: {
  label: string;
  value: string;
  testId: string;
  emphasis?: boolean;
}) {
  return (
    <div>
      <dt className="text-muted-foreground text-[11px] leading-4 font-medium">{label}</dt>
      <dd
        className={`text-sm leading-5 font-semibold tabular-nums sm:text-[15px] ${emphasis ? "text-warning" : ""}`}
        data-testid={testId}
      >
        {value}
      </dd>
    </div>
  );
}
