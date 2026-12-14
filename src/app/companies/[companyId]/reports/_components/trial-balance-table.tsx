"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Icon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableWrap, TBody, Td, Th, THead } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { indentClass, LINK_CLASS } from "../_lib/links";
import { Amount, Balance, type BalanceView } from "./amount";

/**
 * One Trial Balance row exactly as the server computed it. Every amount is already formatted text (Indian grouping);
 * this component adds no numbers, it only shows, hides and orders rows. Group subtotals are the SERVER's numbers: hiding
 * a ledger never changes them.
 */
export interface TbRowView {
  kind: "group" | "ledger";
  id: string;
  /** Indentation level; a group's rows are the ones after it with a greater depth. */
  depth: number;
  name: string;
  code: string | null;
  /** The class of a top-level group ("Assets"), else `null`. */
  nature: string | null;
  isActive: boolean;
  /** Drill-down link to the ledger statement (ledger rows only). */
  href: string | null;
  opening: BalanceView;
  debit: string;
  credit: string;
  closing: BalanceView;
}

// Solid (not translucent) tints: the first column is sticky, so its background must match the row exactly.
const GROUP_TOP = "bg-muted";
const GROUP_SUB = "bg-[color-mix(in_oklch,var(--muted)_45%,var(--card))]";
const NUM = "px-3 py-1.5 text-right align-middle";
const FOOT =
  "bg-muted text-foreground sticky bottom-0 z-[1] align-middle shadow-[inset_0_2px_0_var(--input)] print:static";
const STICKY_HEAD = "sticky top-0 z-20 bg-muted shadow-[inset_0_-1px_0_var(--border)] print:static";

/** The one line for the profit or loss of earlier financial years (balance forward); not a ledger, not in any group. */
export interface TbBroughtForwardView {
  label: string;
  opening: BalanceView;
  closing: BalanceView;
}

export function TrialBalanceTable({
  rows,
  caption,
  totals,
  ledgerCount,
  broughtForward = null,
}: {
  rows: TbRowView[];
  caption: string;
  totals: { debit: string; credit: string };
  ledgerCount: number;
  broughtForward?: TbBroughtForwardView | null;
}) {
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const needle = query.trim().toLowerCase();
  const showBroughtForward =
    broughtForward !== null && (!needle || broughtForward.label.toLowerCase().includes(needle));

  const { visible, matchCount } = useMemo(() => {
    const matches = (row: TbRowView): boolean =>
      !needle || row.name.toLowerCase().includes(needle) || (row.code?.toLowerCase().includes(needle) ?? false);

    // Which groups have a matching ledger somewhere below them (rows are in tree order: a group, then what is under it).
    const hasMatch = new Set<string>();
    const stack: TbRowView[] = [];
    let found = 0;
    for (const row of rows) {
      while (stack.length > 0 && (stack[stack.length - 1]?.depth ?? -1) >= row.depth) stack.pop();
      if (row.kind === "group") stack.push(row);
      else if (matches(row)) {
        found += 1;
        for (const ancestor of stack) hasMatch.add(ancestor.id);
      }
    }

    const out: TbRowView[] = [];
    let hiddenBelow: number | null = null; // depth of the collapsed group whose rows are being skipped
    for (const row of rows) {
      if (hiddenBelow !== null) {
        if (row.depth > hiddenBelow) continue;
        hiddenBelow = null;
      }
      if (row.kind === "ledger") {
        if (matches(row)) out.push(row);
      } else if (!needle || hasMatch.has(row.id)) {
        out.push(row);
        // While searching, every group that holds a match stays open so the match is visible.
        if (!needle && collapsed.has(row.id)) hiddenBelow = row.depth;
      }
    }
    return { visible: out, matchCount: found };
  }, [rows, needle, collapsed]);

  const groupIds = useMemo(() => rows.filter((r) => r.kind === "group").map((r) => r.id), [rows]);

  function toggle(id: string) {
    setCollapsed((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 print:hidden">
        <div className="relative w-full sm:w-72">
          <Icon
            name="search"
            className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
          />
          <Input
            type="search"
            aria-label="Find a ledger by name"
            placeholder="Find a ledger by name…"
            autoComplete="off"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="h-11 pl-9 sm:h-9"
          />
        </div>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            className="h-11 sm:h-9"
            onClick={() => setCollapsed(new Set(groupIds))}
            disabled={Boolean(needle)}
          >
            Collapse all
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="h-11 sm:h-9"
            onClick={() => setCollapsed(new Set())}
            disabled={Boolean(needle)}
          >
            Expand all
          </Button>
        </div>
        <p role="status" className="text-muted-foreground text-[13px] sm:ml-auto">
          {needle
            ? `${matchCount} of ${ledgerCount} ${ledgerCount === 1 ? "ledger matches" : "ledgers match"}. Group totals still include every ledger in the group.`
            : `${ledgerCount} ${ledgerCount === 1 ? "ledger" : "ledgers"}`}
        </p>
      </div>

      <TableWrap className="rounded-lg shadow-none sm:max-h-[min(72vh,54rem)] print:max-h-none print:overflow-visible print:rounded-none print:border-0">
        <Table className="text-[13px]">
          <caption className="sr-only">{caption}</caption>
          <THead className="bg-transparent">
            <tr className="h-9">
              <Th className={cn(STICKY_HEAD, "left-0 z-30 px-3 sm:min-w-44")}>Group and ledger</Th>
              <Th className={cn(STICKY_HEAD, "px-3 text-right")}>Opening</Th>
              <Th className={cn(STICKY_HEAD, "px-3 text-right")}>Debit</Th>
              <Th className={cn(STICKY_HEAD, "px-3 text-right")}>Credit</Th>
              <Th className={cn(STICKY_HEAD, "px-3 text-right")}>Closing balance</Th>
            </tr>
          </THead>
          <TBody>
            {visible.length === 0 && !showBroughtForward ? (
              <tr>
                <td colSpan={5} className="text-muted-foreground px-3 py-8 text-center">
                  No ledger matches “{query.trim()}”.
                </td>
              </tr>
            ) : null}
            {visible.map((row) => {
              if (row.kind === "group") {
                const isCollapsed = !needle && collapsed.has(row.id);
                const tint = row.depth === 0 ? GROUP_TOP : GROUP_SUB;
                return (
                  <tr
                    key={`g-${row.id}`}
                    className={cn("h-10 font-semibold print:border-t print:border-foreground/30", tint)}
                  >
                    <Th
                      scope="row"
                      className={cn(
                        "sticky left-0 z-[1] px-3 py-1 align-middle text-[13px] font-semibold whitespace-normal max-sm:max-w-44 max-sm:shadow-[1px_0_0_var(--border)]",
                        tint,
                      )}
                    >
                      <div className={cn(indentClass(row.depth), "flex flex-wrap items-center gap-x-2")}>
                        <button
                          type="button"
                          aria-expanded={!isCollapsed}
                          onClick={() => toggle(row.id)}
                          disabled={Boolean(needle)}
                          className="focus-visible:ring-ring hover:bg-foreground/5 -ml-1 flex min-h-8 items-center gap-1 rounded-md py-0.5 pr-2 pl-1 text-left font-semibold outline-none focus-visible:ring-2 disabled:pointer-events-none"
                        >
                          <Icon
                            name={isCollapsed ? "chevron-right" : "chevron-down"}
                            className="text-muted-foreground size-4 shrink-0 print:hidden"
                          />
                          <span className="sr-only">Group: </span>
                          {row.name}
                        </button>
                        {row.nature ? (
                          <span className="text-muted-foreground text-xs font-normal">{row.nature}</span>
                        ) : null}
                      </div>
                    </Th>
                    <Td className={NUM}>
                      <Balance value={row.opening} />
                    </Td>
                    <Td className={NUM}>
                      <Amount value={row.debit} />
                    </Td>
                    <Td className={NUM}>
                      <Amount value={row.credit} />
                    </Td>
                    <Td className={NUM}>
                      <Balance value={row.closing} />
                    </Td>
                  </tr>
                );
              }
              return (
                <tr key={`l-${row.id}`} className="group/row hover:bg-muted h-10">
                  <Th
                    scope="row"
                    className="bg-card group-hover/row:bg-muted sticky left-0 z-[1] px-3 py-1 align-middle text-[13px] font-normal whitespace-normal max-sm:max-w-44 max-sm:shadow-[1px_0_0_var(--border)]"
                  >
                    <div className={cn(indentClass(row.depth), "flex flex-wrap items-center gap-x-2")}>
                      <span className="inline-block w-5 shrink-0" aria-hidden="true" />
                      <span className="sr-only">Ledger: </span>
                      {row.href ? (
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
                      {row.isActive ? null : <Badge variant="neutral">Inactive</Badge>}
                    </div>
                  </Th>
                  <Td className={NUM}>
                    <Balance value={row.opening} />
                  </Td>
                  <Td className={NUM}>
                    <Amount value={row.debit} />
                  </Td>
                  <Td className={NUM}>
                    <Amount value={row.credit} />
                  </Td>
                  <Td className={NUM}>
                    <Balance value={row.closing} />
                  </Td>
                </tr>
              );
            })}
            {broughtForward && showBroughtForward ? (
              <tr className="h-10 font-semibold print:border-t print:border-foreground/30">
                <Th
                  scope="row"
                  className="bg-card sticky left-0 z-[1] px-3 py-1 align-middle text-[13px] font-semibold whitespace-normal max-sm:max-w-44 max-sm:shadow-[1px_0_0_var(--border)]"
                >
                  {broughtForward.label}
                </Th>
                <Td className={NUM}>
                  <Balance value={broughtForward.opening} />
                </Td>
                <Td className={NUM}>
                  <Amount value="0.00" />
                </Td>
                <Td className={NUM}>
                  <Amount value="0.00" />
                </Td>
                <Td className={NUM}>
                  <Balance value={broughtForward.closing} />
                </Td>
              </tr>
            ) : null}
          </TBody>
          <tfoot className="font-semibold">
            <tr className="h-11">
              <Th scope="row" className={cn(FOOT, "left-0 z-[2] px-3 text-sm font-semibold")}>
                Total
              </Th>
              <Td className={cn(FOOT, "px-3")} />
              <Td className={cn(FOOT, NUM, "text-sm")}>
                <Amount value={totals.debit} />
              </Td>
              <Td className={cn(FOOT, NUM, "text-sm")}>
                <Amount value={totals.credit} />
              </Td>
              <Td className={cn(FOOT, "px-3")} />
            </tr>
          </tfoot>
        </Table>
      </TableWrap>
    </div>
  );
}
