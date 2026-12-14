"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { Icon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableWrap, TBody, Td, Th, THead } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { AddPartyForm, MarkPartyForm, Panel } from "./party-forms";
import { matchesQuery, partyInitials, type AccountOption, type GroupOption, type KindValue } from "./party-model";

/**
 * The parties list: type chips (links, filtered on the server), a search box (filtered here, instantly), the Add / Mark
 * forms and the table. Everything it shows is plain data from the server page: amounts arrive already formatted as
 * text ("₹20,000.00"), nothing is calculated here. The forms and the Receive / Pay links exist only for people with
 * the matching permission (the page decides); hiding a control is convenience: every action re-checks the permission
 * in the database.
 */

export interface RegisterRow {
  id: string;
  name: string;
  code: string | null;
  kind: KindValue;
  kindLabel: string;
  isActive: boolean;
  /** The balance in plain words ("To receive", "Settled"); `null` when balances are hidden from this person. */
  words: string | null;
  /** "debit" = in your favour, "credit" = in the other party's favour, "zero" = settled. */
  side: "debit" | "credit" | "zero" | null;
  /** The formatted amount ("₹20,000.00"); `null` when settled or hidden. */
  amount: string | null;
}

export type RegisterFilter = "all" | "customer" | "supplier";

const FILTERS: { value: RegisterFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "customer", label: "Customers" },
  { value: "supplier", label: "Suppliers" },
];

const chipClass =
  "inline-flex h-11 items-center gap-1 rounded-full border px-3.5 text-[13px] leading-5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring sm:h-9";
const chipActive = "border-primary bg-primary text-primary-foreground font-medium";
const chipIdle = "bg-card text-foreground hover:bg-muted";

function Balance({ row }: { row: RegisterRow }) {
  if (row.words === null || row.side === null) return null;
  if (row.side === "zero") return <span className="text-muted-foreground">{row.words}</span>;
  return (
    <span className="inline-flex flex-wrap items-baseline justify-start gap-x-2 sm:justify-end">
      <span className={cn("text-xs font-medium", row.side === "debit" ? "text-success" : "text-destructive")}>
        {row.words}
      </span>
      <span className="font-medium tabular-nums">{row.amount}</span>
    </span>
  );
}

function Avatar({ name }: { name: string }) {
  return (
    <span
      aria-hidden="true"
      className="bg-accent text-accent-foreground hidden size-7 shrink-0 place-items-center rounded-full text-[11px] font-semibold sm:grid"
    >
      {partyInitials(name)}
    </span>
  );
}

function SearchBox({ value, onChange }: { value: string; onChange: (next: string) => void }) {
  return (
    <div className="relative w-full sm:w-64">
      <Icon
        name="search"
        className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
      />
      <Input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape" && value !== "") {
            event.preventDefault();
            onChange("");
          }
        }}
        placeholder="Search by name or code"
        aria-label="Search parties"
        autoComplete="off"
        className="h-11 pr-9 pl-9 sm:h-9 [&::-webkit-search-cancel-button]:appearance-none"
      />
      {value !== "" ? (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => onChange("")}
          className="text-muted-foreground hover:text-foreground focus-visible:ring-ring absolute top-1/2 right-1 grid size-9 -translate-y-1/2 place-items-center rounded-md outline-none focus-visible:ring-2 sm:size-7"
        >
          <Icon name="x" />
        </button>
      ) : null}
    </div>
  );
}

export function PartyRegister({
  companyId,
  filter,
  counts,
  rows,
  isEmpty,
  showBalances,
  canManage,
  canCreate,
  groups,
  defaultGroups,
  ledgers,
}: {
  companyId: string;
  filter: RegisterFilter;
  counts: Record<RegisterFilter, number>;
  rows: readonly RegisterRow[];
  /** No party exists at all (whatever the filter). */
  isEmpty: boolean;
  showBalances: boolean;
  canManage: boolean;
  canCreate: boolean;
  groups: readonly GroupOption[];
  defaultGroups: Readonly<Record<KindValue, string | null>>;
  ledgers: readonly AccountOption[];
}) {
  const panelId = useId();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<"add" | "mark" | null>(null);
  const toggle = (panel: "add" | "mark") => setOpen((current) => (current === panel ? null : panel));
  const close = () => setOpen(null);
  const base = `/companies/${companyId}/parties`;
  const shown = query.trim() === "" ? rows : rows.filter((row) => matchesQuery(row, query));

  const actions = canManage ? (
    <div className="flex w-full flex-wrap items-center gap-2 sm:ml-auto sm:w-auto">
      <Button
        type="button"
        variant="outline"
        className="h-11 sm:h-9"
        aria-expanded={open === "mark"}
        aria-controls={open === "mark" ? panelId : undefined}
        onClick={() => toggle("mark")}
      >
        Mark an existing ledger as a party
      </Button>
      <Button
        type="button"
        className="h-11 sm:h-9"
        aria-expanded={open === "add"}
        aria-controls={open === "add" ? panelId : undefined}
        onClick={() => toggle("add")}
      >
        <Icon name="plus" />
        Add party
      </Button>
    </div>
  ) : null;

  const panel =
    open === "add" ? (
      <Panel id={panelId} label="Add a party">
        <AddPartyForm companyId={companyId} groups={groups} defaultGroups={defaultGroups} onClose={close} />
      </Panel>
    ) : open === "mark" ? (
      <Panel id={panelId} label="Mark an existing ledger as a party">
        <MarkPartyForm companyId={companyId} ledgers={ledgers} onClose={close} />
      </Panel>
    ) : null;

  if (isEmpty) {
    return (
      <div className="space-y-3">
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
        {panel}
        <div className="bg-card flex flex-col items-center gap-2 rounded-lg border border-dashed px-6 py-10 text-center">
          <p className="text-sm font-semibold">No parties yet.</p>
          <div className="text-muted-foreground max-w-md text-sm">
            {canManage ? (
              <>
                A party is a customer or a supplier. Use <strong>Add party</strong> to create one, or{" "}
                <strong>Mark an existing ledger as a party</strong> to use a ledger you already have, for example one
                under Sundry Debtors. Nothing changes in your books either way.
              </>
            ) : (
              "Someone with permission to manage accounts needs to add the first customer or supplier."
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <section aria-labelledby="parties-heading" className="space-y-3">
      <h2 id="parties-heading" className="sr-only">
        List of parties
      </h2>
      <div className="flex flex-wrap items-center gap-2">
        <nav aria-label="Filter parties" className="flex flex-wrap items-center gap-1.5">
          {FILTERS.map((f) => (
            <Link
              key={f.value}
              href={f.value === "all" ? base : `${base}?kind=${f.value}`}
              aria-current={filter === f.value ? "page" : undefined}
              className={`${chipClass} ${filter === f.value ? chipActive : chipIdle}`}
            >
              {f.label} <span className="tabular-nums">({counts[f.value]})</span>
            </Link>
          ))}
        </nav>
        <SearchBox value={query} onChange={setQuery} />
        {actions}
      </div>

      {panel}

      {rows.length === 0 ? (
        <div className="bg-card flex flex-col items-center gap-2 rounded-lg border border-dashed px-6 py-10 text-center">
          <p className="text-sm font-semibold">{filter === "customer" ? "No customers yet." : "No suppliers yet."}</p>
          <p className="text-muted-foreground max-w-md text-sm">Try the All view, or add one with Add party.</p>
        </div>
      ) : shown.length === 0 ? (
        <div className="bg-card space-y-3 rounded-lg border px-6 py-10 text-center">
          <p className="text-sm font-semibold">No party matches “{query.trim()}”.</p>
          <p className="text-muted-foreground text-sm">Check the spelling, or search by a party code.</p>
          <Button type="button" variant="outline" className="h-11 sm:h-9" onClick={() => setQuery("")}>
            Clear search
          </Button>
        </div>
      ) : (
        <TableWrap className="rounded-lg shadow-none">
          <Table aria-label="Parties" className="min-w-0 text-[13px] sm:min-w-max">
            <THead>
              <tr>
                <Th className="px-3 py-2 text-xs">Party</Th>
                <Th className="hidden px-3 py-2 text-xs sm:table-cell">Type</Th>
                <Th className="hidden px-3 py-2 text-xs md:table-cell">Code</Th>
                {showBalances ? <Th className="hidden px-3 py-2 text-right text-xs sm:table-cell">Balance</Th> : null}
                {canCreate ? (
                  <Th className="px-3 py-2">
                    <span className="sr-only">Actions</span>
                  </Th>
                ) : null}
              </tr>
            </THead>
            <TBody>
              {shown.map((p) => (
                <tr key={p.id} className={cn("hover:bg-muted/40", !p.isActive && "text-muted-foreground bg-muted/30")}>
                  <Td className="px-3 py-1.5 align-middle">
                    <div className="flex items-center gap-2.5">
                      <Avatar name={p.name} />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <Link
                            href={`${base}/${p.id}`}
                            className="focus-visible:ring-ring rounded-sm font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2"
                          >
                            {p.name}
                          </Link>
                          {p.isActive ? null : <Badge>Inactive</Badge>}
                        </div>
                        {/* On a narrow screen the type, code and balance sit under the name instead of in their own columns. */}
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 sm:hidden">
                          <Badge variant={p.kind === "customer" ? "info" : "neutral"}>{p.kindLabel}</Badge>
                          {p.code ? <span className="text-muted-foreground font-mono text-xs">{p.code}</span> : null}
                          {showBalances ? <Balance row={p} /> : null}
                        </div>
                      </div>
                    </div>
                  </Td>
                  <Td className="hidden px-3 py-1.5 align-middle sm:table-cell">
                    <Badge variant={p.kind === "customer" ? "info" : "neutral"}>{p.kindLabel}</Badge>
                  </Td>
                  <Td className="text-muted-foreground hidden px-3 py-1.5 align-middle font-mono text-xs md:table-cell">
                    {p.code ?? ""}
                  </Td>
                  {showBalances ? (
                    <Td className="hidden px-3 py-1.5 text-right align-middle sm:table-cell">
                      <Balance row={p} />
                    </Td>
                  ) : null}
                  {canCreate ? (
                    <Td className="px-3 py-1.5 align-middle">
                      {p.isActive ? (
                        <div className="flex items-center justify-end gap-1.5">
                          <Button asChild size="sm" variant="outline" className="h-11 sm:h-8">
                            <Link href={`${base}/${p.id}?action=receive`} aria-label={`Receive money from ${p.name}`}>
                              <Icon name="arrow-down" />
                              Receive
                            </Link>
                          </Button>
                          <Button asChild size="sm" variant="outline" className="h-11 sm:h-8">
                            <Link href={`${base}/${p.id}?action=pay`} aria-label={`Pay money to ${p.name}`}>
                              <Icon name="arrow-up" />
                              Pay
                            </Link>
                          </Button>
                        </div>
                      ) : null}
                    </Td>
                  ) : null}
                </tr>
              ))}
            </TBody>
          </Table>
        </TableWrap>
      )}
      <p className="text-muted-foreground text-xs">
        {query.trim() !== "" && shown.length > 0 ? `Showing ${shown.length} of ${rows.length}. ` : ""}
        {showBalances
          ? "Balances count posted vouchers only; drafts are not included. “You will receive” adds up every balance in your favour and “You will pay” every balance in the other party’s favour, customers and suppliers together."
          : "Balances are shown to people who may view vouchers."}
      </p>
    </section>
  );
}
