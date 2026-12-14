import Link from "next/link";
import { Icon } from "@/components/icons";
import type { NavGroup } from "./nav-config";
import { SidebarNav } from "./sidebar-nav";

/** The first letter of the company name, for the tile (decorative: the name itself is shown next to it). */
function initialOf(name: string): string {
  const first = [...name.trim()][0];
  return first ? first.toUpperCase() : "?";
}

/**
 * Everything the company sidebar shows (and the phone drawer repeats): who and where you are, a way back to the
 * company list, and the grouped navigation. Server component; the navigation itself is the client `SidebarNav`.
 */
export function CompanySidebarContent({
  companyId,
  companyName,
  role,
  groups,
}: {
  companyId: string;
  companyName: string;
  role: string | null;
  groups: readonly NavGroup[];
}) {
  return (
    <div className="flex min-h-full flex-col">
      <div className="border-b px-4 py-4">
        <div className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className="bg-primary text-primary-foreground grid size-9 shrink-0 place-items-center rounded-md text-sm font-semibold"
          >
            {initialOf(companyName)}
          </span>
          <div className="min-w-0">
            <p className="text-sm leading-5 font-semibold break-words" title={companyName}>
              <span className="line-clamp-2">{companyName}</span>
            </p>
            <p className="text-muted-foreground truncate text-xs">{role ?? "Member"}</p>
          </div>
        </div>
        <Link
          href="/companies"
          className="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring -mx-1.5 mt-3 flex h-9 items-center gap-2 rounded-md px-1.5 text-[13px] font-medium transition-colors outline-none focus-visible:ring-2 lg:h-8"
        >
          <Icon name="chevrons-up-down" className="size-3.5 shrink-0" />
          All companies
        </Link>
      </div>
      <SidebarNav companyId={companyId} groups={groups} />
    </div>
  );
}
