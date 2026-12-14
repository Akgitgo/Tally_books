import type { ReactNode } from "react";
import { Icon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export interface SummaryItem {
  label: string;
  value: ReactNode;
  /** One short line under the value (muted). */
  hint?: ReactNode;
}

/**
 * The key figures of a report in one bordered strip (four cells: 2 x 2 on a phone, one row from `lg`). The hairlines
 * between the cells are the strip's background showing through a 1px gap. Every figure is formatted by the server.
 */
export function SummaryStrip({ label, items }: { label: string; items: SummaryItem[] }) {
  return (
    <dl
      aria-label={label}
      className="bg-border grid grid-cols-2 gap-px overflow-hidden rounded-lg border lg:grid-cols-4 print:grid-cols-4 print:rounded-none"
    >
      {items.map((item) => (
        <div key={item.label} className="bg-card min-w-0 px-4 py-3">
          <dt className="text-muted-foreground text-xs font-medium">{item.label}</dt>
          <dd className="mt-1 text-lg leading-6 font-semibold tabular-nums">{item.value}</dd>
          {item.hint ? <dd className="text-muted-foreground mt-0.5 text-xs">{item.hint}</dd> : null}
        </div>
      ))}
    </dl>
  );
}

/** Whether debit and credit totals agree: an icon AND words, never colour alone. */
export function AgreeChip({ agree, className }: { agree: boolean; className?: string }) {
  return agree ? (
    <Badge variant="success" className={cn("px-2.5 py-1 text-[13px]", className)}>
      <Icon name="check" className="size-3.5" />
      Totals agree
    </Badge>
  ) : (
    <Badge variant="danger" className={cn("px-2.5 py-1 text-[13px]", className)}>
      <Icon name="alert" className="size-3.5" />
      Out of balance
    </Badge>
  );
}
