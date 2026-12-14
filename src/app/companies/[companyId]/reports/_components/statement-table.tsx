import Link from "next/link";
import type { ReactNode } from "react";
import { Icon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Table, TableWrap, TBody, Td, Th, THead } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { indentClass, LINK_CLASS } from "../_lib/links";
import { Balance, type BalanceView } from "./amount";

/**
 * One row of a Profit and Loss or Balance Sheet exactly as the server computed it. Every amount is already formatted
 * text (Indian grouping, natural direction, a contra balance with its Dr / Cr marker); this component does no
 * arithmetic. A `line` is a single explicit line that is not a ledger (the profit and loss account on the Balance Sheet).
 */
export interface StatementRowView {
  kind: "group" | "ledger" | "line";
  id: string;
  /** Indentation level; a group's rows are the ones after it with a greater depth. */
  depth: number;
  name: string;
  isActive?: boolean;
  /** Drill-down link: the ledger statement for a ledger, the Profit and Loss for the profit and loss line. */
  href?: string | null;
  /** Words for the link when it is not the row's name (a `line`). */
  hrefLabel?: string;
  value: BalanceView;
}

export interface StatementSectionView {
  id: string;
  title: string;
  rows: StatementRowView[];
  totalLabel: string;
  total: BalanceView;
  /** Shown instead of rows when the section has none. */
  emptyText: string;
}

const NUM = "px-3 py-1.5 text-right align-middle";
const GROUP_TOP = "bg-muted";
const GROUP_SUB = "bg-[color-mix(in_oklch,var(--muted)_45%,var(--card))]";

/**
 * The statement as ONE table: for each section a heading row, its nested groups and ledgers, and a total row; then
 * optional closing rows (the net profit or loss). Two columns, so it reads on a phone without sideways scrolling.
 */
export function StatementTable({
  caption,
  sections,
  closing,
}: {
  caption: string;
  sections: StatementSectionView[];
  /** Rows after the last section, for example the net profit or net loss. */
  closing?: { label: ReactNode; value: BalanceView }[];
}) {
  return (
    <TableWrap className="rounded-lg shadow-none print:overflow-visible print:rounded-none print:border-0">
      <Table className="min-w-0 text-[13px]">
        <caption className="sr-only">{caption}</caption>
        <THead className="bg-muted">
          <tr className="h-9">
            <Th className="px-3">Group and ledger</Th>
            <Th className="px-3 text-right">Amount</Th>
          </tr>
        </THead>
        {sections.map((section) => (
          <TBody key={section.id}>
            <tr className="h-10 bg-muted/40 print:border-t print:border-foreground/30">
              <Th scope="rowgroup" colSpan={2} className="px-3 py-1 text-sm font-semibold">
                {section.title}
              </Th>
            </tr>
            {section.rows.length === 0 ? (
              <tr>
                <td colSpan={2} className="text-muted-foreground px-3 py-4 text-center">
                  {section.emptyText}
                </td>
              </tr>
            ) : null}
            {section.rows.map((row) => {
              if (row.kind === "group") {
                return (
                  <tr key={`g-${row.id}`} className={cn("h-10 font-semibold", row.depth === 0 ? GROUP_TOP : GROUP_SUB)}>
                    <Th scope="row" className="px-3 py-1 align-middle text-[13px] font-semibold whitespace-normal">
                      <div className={indentClass(row.depth)}>
                        <span className="sr-only">Group: </span>
                        {row.name}
                      </div>
                    </Th>
                    <Td className={NUM}>
                      <Balance value={row.value} />
                    </Td>
                  </tr>
                );
              }
              const isLine = row.kind === "line";
              return (
                <tr key={`${row.kind}-${row.id}`} className="hover:bg-muted h-10">
                  <Th scope="row" className="px-3 py-1.5 align-middle text-[13px] font-normal whitespace-normal">
                    <div className={cn(indentClass(row.depth), "flex flex-wrap items-center gap-x-2")}>
                      {isLine ? null : <span className="sr-only">Ledger: </span>}
                      {!isLine && row.href ? (
                        <Link
                          href={row.href}
                          className={cn(
                            LINK_CLASS,
                            "group/link inline-flex items-center gap-0.5 print:text-foreground",
                          )}
                        >
                          {row.name}
                          <Icon
                            name="chevron-right"
                            className="text-muted-foreground group-hover/link:text-primary size-3.5 shrink-0 opacity-50 group-hover/link:opacity-100 print:hidden"
                          />
                        </Link>
                      ) : (
                        row.name
                      )}
                      {isLine && row.href ? (
                        <Link href={row.href} className={cn(LINK_CLASS, "text-xs whitespace-nowrap print:hidden")}>
                          {row.hrefLabel ?? "Details"}
                        </Link>
                      ) : null}
                      {row.isActive === false ? <Badge variant="neutral">Inactive</Badge> : null}
                    </div>
                  </Th>
                  <Td className={NUM}>
                    <Balance value={row.value} />
                  </Td>
                </tr>
              );
            })}
            <tr className="bg-muted h-11 font-semibold print:border-t print:border-foreground/30">
              <Th scope="row" className="px-3 text-sm font-semibold whitespace-normal">
                {section.totalLabel}
              </Th>
              <Td className={cn(NUM, "text-sm")}>
                <Balance value={section.total} />
              </Td>
            </tr>
          </TBody>
        ))}
        {closing && closing.length > 0 ? (
          <tfoot className="font-semibold">
            {closing.map((row, index) => (
              <tr key={index} className="bg-muted border-input h-12 border-t-2">
                <Th scope="row" className="px-3 text-sm font-semibold whitespace-normal">
                  {row.label}
                </Th>
                <Td className={cn(NUM, "text-sm")}>
                  <Balance value={row.value} />
                </Td>
              </tr>
            ))}
          </tfoot>
        ) : null}
      </Table>
    </TableWrap>
  );
}
