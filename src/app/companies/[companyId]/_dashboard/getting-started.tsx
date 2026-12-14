import Link from "next/link";
import { Icon } from "@/components/icons";
import type { ChecklistItem } from "@/modules/dashboard";
import { companyHref } from "./format";
import { Note, Panel } from "./panel";

/**
 * Setup steps, derived from what exists in the books (a financial year, the chart of accounts, a ledger, a party, a
 * posted voucher). Done or still to do is written out and drawn with a different SHAPE (a tick or an empty circle), never
 * by colour alone. The page hides the whole panel once every step is done.
 */
export function GettingStartedPanel({ companyId, items }: { companyId: string; items: ChecklistItem[] }) {
  const done = items.filter((i) => i.done).length;
  const next = items.find((i) => !i.done);
  const canChangeAnything = items.some((i) => !i.done && i.canDo);
  return (
    <Panel
      id="setup-heading"
      title="Getting started"
      action={
        <span className="text-muted-foreground text-xs tabular-nums">
          {done} of {items.length} done
        </span>
      }
    >
      <ol className="divide-y">
        {items.map((i) => (
          <li key={i.key} className="flex min-h-11 items-center gap-3 px-4 py-2 text-[13px]">
            {i.done ? (
              <span
                aria-hidden="true"
                className="bg-success-soft text-success border-success/25 flex size-5 shrink-0 items-center justify-center rounded-full border"
              >
                <Icon name="check" className="size-3" />
              </span>
            ) : (
              <span aria-hidden="true" className="border-input size-5 shrink-0 rounded-full border-2" />
            )}
            {i.done ? (
              <span className="text-muted-foreground min-w-0 flex-1">{i.label}</span>
            ) : (
              <Link
                href={companyHref(companyId, i.path)}
                aria-current={i === next ? "step" : undefined}
                className={`focus-visible:ring-ring min-w-0 flex-1 rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2 ${i === next ? "text-primary font-semibold" : "font-medium"}`}
              >
                {i.label}
              </Link>
            )}
            <span className="text-muted-foreground text-xs whitespace-nowrap">{i.done ? "Done" : "To do"}</span>
          </li>
        ))}
      </ol>
      {!canChangeAnything ? (
        <Note className="border-t px-4 py-2.5">
          You can look at this company but not change it. Ask an Owner or Accountant to finish the setup.
        </Note>
      ) : null}
    </Panel>
  );
}
