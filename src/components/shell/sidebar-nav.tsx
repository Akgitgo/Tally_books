"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useId } from "react";
import { Icon } from "@/components/icons";
import { isNavItemActive, type NavGroup } from "./nav-config";

/**
 * The grouped section links of the company sidebar and of the phone drawer. The current page carries
 * `aria-current="page"` (and a heavier weight plus a left bar, so the state is not colour alone); sub-pages keep their
 * section active. Rows are 44px high on a phone and 36px from `lg`, where the sidebar is shown.
 */
export function SidebarNav({ companyId, groups }: { companyId: string; groups: readonly NavGroup[] }) {
  const pathname = usePathname();
  const uid = useId();
  const base = `/companies/${companyId}`;
  return (
    <nav aria-label="Company sections" className="px-3 py-3">
      {groups.map((group, index) => {
        const headingId = `${uid}-group-${index}`;
        return (
          <div key={group.label ?? "top"} className={index === 0 ? "" : "mt-5"}>
            {group.label ? (
              <p
                id={headingId}
                className="text-muted-foreground px-2.5 pb-1.5 text-[11px] font-semibold tracking-wider uppercase"
              >
                {group.label}
              </p>
            ) : null}
            <ul aria-labelledby={group.label ? headingId : undefined} className="space-y-0.5">
              {group.items.map((item) => {
                const active = isNavItemActive(pathname, base, item.path);
                return (
                  <li key={item.path}>
                    <Link
                      href={`${base}${item.path}`}
                      aria-current={active ? "page" : undefined}
                      className="group text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring aria-[current=page]:bg-accent aria-[current=page]:text-accent-foreground relative flex h-11 items-center gap-2.5 rounded-md px-2.5 text-sm font-medium transition-colors outline-none focus-visible:ring-2 aria-[current=page]:font-semibold aria-[current=page]:before:absolute aria-[current=page]:before:inset-y-1.5 aria-[current=page]:before:-left-3 aria-[current=page]:before:w-[3px] aria-[current=page]:before:rounded-r-full aria-[current=page]:before:bg-primary lg:h-9"
                    >
                      <Icon name={item.icon} className="group-aria-[current=page]:text-primary size-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}
