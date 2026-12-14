"use client";

import { useId } from "react";
import { Icon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { NewGroupForm, StarterChartForm } from "./chart-forms";

/** The two ways to begin with an empty chart (shown to people who may manage it): the PROVISIONAL starter list, or nothing. */
export function EmptyChartChoices({ companyId }: { companyId: string }) {
  const uid = useId();
  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="bg-accent text-accent-foreground grid size-9 shrink-0 place-items-center rounded-lg"
        >
          <Icon name="folder" className="size-5" />
        </span>
        <div className="space-y-0.5">
          <p className="text-[15px] font-semibold">Your chart of accounts is empty.</p>
          <p className="text-muted-foreground text-sm">
            Choose how to begin. You can rename, move or deactivate anything later.
          </p>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div
          role="group"
          aria-labelledby={`${uid}-starter-title`}
          className="bg-card flex flex-col gap-4 rounded-lg border p-4 sm:p-5"
        >
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 id={`${uid}-starter-title`} className="text-[15px] font-semibold">
                Load the starter chart
              </h3>
              <Badge variant="warning">Provisional</Badge>
            </div>
            <p className="text-muted-foreground text-sm">
              The usual groups, such as Current Assets, Bank Accounts and Sales Accounts. Ledgers come afterwards.
            </p>
          </div>
          <p id={`${uid}-starter-note`} className="text-[13px]">
            A starter list of groups modelled on Tally&apos;s structure. It has not been reviewed by a Chartered
            Accountant: you can rename, move or deactivate anything.
          </p>
          <div className="mt-auto">
            <StarterChartForm companyId={companyId} noteId={`${uid}-starter-note`} />
          </div>
        </div>

        <div
          role="group"
          aria-labelledby={`${uid}-empty-title`}
          className="bg-card flex flex-col gap-4 rounded-lg border p-4 sm:p-5"
        >
          <div className="space-y-1">
            <h3 id={`${uid}-empty-title`} className="text-[15px] font-semibold">
              Start empty: add your own groups
            </h3>
            <p className="text-muted-foreground text-sm">
              Create your first group yourself, then add more and your ledgers.
            </p>
          </div>
          <NewGroupForm companyId={companyId} parentId={null} announce />
        </div>
      </div>
    </div>
  );
}
