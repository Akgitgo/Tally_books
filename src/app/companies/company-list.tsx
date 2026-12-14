"use client";

import Link from "next/link";
import { useId, useMemo, useState } from "react";
import { Icon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SEARCH_FROM, filterCompanies, initialOf, sortCompanies, type CompanyRow } from "./company-filter";

const count = (n: number) => `${n} ${n === 1 ? "company" : "companies"}`;

/**
 * The company chooser: one row per company the signed-in user actively belongs to, alphabetical. The whole row is the
 * link (its accessible name carries the company, legal name, role and any two-step marker). A search box appears once
 * the list is long enough to need one. The company ids are the ones the server already put in the links: the chooser
 * only filters what the server returned, it never grants or asserts anything.
 */
export function CompanyList({ companies }: { companies: CompanyRow[] }) {
  const searchId = useId();
  const [query, setQuery] = useState("");
  const sorted = useMemo(() => sortCompanies(companies), [companies]);
  const shown = useMemo(() => filterCompanies(sorted, query), [sorted, query]);
  const searchable = sorted.length >= SEARCH_FROM;
  const filtering = query.trim() !== "";

  return (
    <div className="bg-card overflow-hidden rounded-lg border">
      <div className="flex flex-col gap-2 border-b px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <p aria-live="polite" className="text-muted-foreground text-[13px] font-medium">
          {filtering ? `Showing ${shown.length} of ${count(sorted.length)}` : count(sorted.length)}
        </p>
        {searchable ? (
          <div className="relative w-full sm:max-w-xs">
            <label htmlFor={searchId} className="sr-only">
              Search companies
            </label>
            <Icon
              name="search"
              className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
            />
            <Input
              id={searchId}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by name or role"
              autoComplete="off"
              className="h-11 pl-9 sm:h-9"
            />
          </div>
        ) : null}
      </div>

      {shown.length === 0 ? (
        <div className="flex flex-col items-center gap-3 px-4 py-12 text-center">
          <p className="text-sm">
            No company matches <span className="font-medium break-all">“{query.trim()}”</span>.
          </p>
          <Button type="button" variant="outline" size="sm" onClick={() => setQuery("")}>
            Clear search
          </Button>
        </div>
      ) : (
        <ul aria-label="Companies" className="divide-y">
          {shown.map((c) => (
            <li key={c.id}>
              <Link
                href={`/companies/${c.id}`}
                className="group hover:bg-muted/60 focus-visible:ring-ring focus-visible:bg-muted/60 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-4 py-3.5 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset sm:grid-cols-[auto_minmax(0,1fr)_15rem_auto] sm:gap-x-4"
              >
                <span
                  aria-hidden="true"
                  className="bg-accent text-accent-foreground row-span-2 grid size-10 place-items-center self-start rounded-lg text-sm font-semibold sm:row-span-1 sm:self-center"
                >
                  {initialOf(c.name)}
                </span>
                <span className="min-w-0">
                  <span className="block text-sm leading-5 font-semibold break-words">{c.name}</span>
                  {c.legalName ? (
                    <span className="text-muted-foreground block text-[13px] leading-5 break-words">{c.legalName}</span>
                  ) : null}
                </span>
                <span className="col-start-2 row-start-2 flex flex-wrap items-center gap-1.5 sm:col-start-3 sm:row-start-1">
                  {c.role ? (
                    <Badge variant="info">{c.role}</Badge>
                  ) : (
                    <span className="text-muted-foreground text-xs">No role</span>
                  )}
                  {c.requiresMfa ? (
                    <Badge>
                      <Icon name="lock" className="size-3" />
                      Two-step required
                    </Badge>
                  ) : null}
                </span>
                <span className="text-primary col-start-3 row-start-1 inline-flex items-center justify-end gap-1 text-sm font-medium sm:col-start-4">
                  Open
                  <Icon name="arrow-right" className="size-4 transition-transform group-hover:translate-x-0.5" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
