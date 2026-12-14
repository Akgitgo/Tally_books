import Link from "next/link";
import { Icon, type IconName } from "@/components/icons";
import type { Permission } from "@/lib/permissions";
import { companyHref } from "./format";
import { Panel } from "./panel";

interface Action {
  label: string;
  href: string;
  icon: IconName;
}

interface Group {
  title: string;
  actions: Action[];
}

/**
 * What this member may start from here, from the permissions the server loaded (a convenience: hiding a link is never
 * the security, every page and the database check again). Entering a voucher or an invoice needs `vouchers.create`; money in and out
 * goes through the Parties screen, where a customer or supplier is picked; the reports need `vouchers.view` and
 * `accounts.view` (they show ledger names).
 */
export function quickActionGroups(companyId: string, permissions: readonly Permission[]): Group[] {
  const can = (p: Permission): boolean => permissions.includes(p);
  const to = (path: string): string => companyHref(companyId, path);
  const groups: Group[] = [];

  if (can("vouchers.create")) {
    groups.push({
      title: "Vouchers",
      actions: [
        { label: "New payment", href: to("/vouchers/new?type=payment"), icon: "arrow-up" },
        { label: "New receipt", href: to("/vouchers/new?type=receipt"), icon: "arrow-down" },
        { label: "New contra", href: to("/vouchers/new?type=contra"), icon: "undo" },
        { label: "New journal", href: to("/vouchers/new?type=journal"), icon: "file-text" },
      ],
    });
  }

  if (can("vouchers.create")) {
    groups.push({
      title: "Invoices",
      actions: [
        { label: "New sales invoice", href: to("/invoices/new?kind=sales"), icon: "file-text" },
        { label: "New purchase bill", href: to("/invoices/new?kind=purchase"), icon: "receipt" },
      ],
    });
  }

  const parties: Action[] = [];
  if (can("vouchers.create") && can("accounts.view")) {
    parties.push(
      { label: "Receive money", href: to("/parties?kind=customer"), icon: "wallet" },
      { label: "Pay money", href: to("/parties?kind=supplier"), icon: "landmark" },
    );
  }
  if (can("accounts.manage")) parties.push({ label: "Add party", href: to("/parties"), icon: "plus" });
  if (parties.length > 0) groups.push({ title: "Parties", actions: parties });

  if (can("vouchers.view") && can("accounts.view")) {
    groups.push({
      title: "Reports",
      actions: [
        { label: "Trial Balance", href: to("/reports/trial-balance"), icon: "chart" },
        { label: "Day Book", href: to("/reports/day-book"), icon: "book" },
      ],
    });
  }
  return groups;
}

export function QuickActionsPanel({ groups }: { groups: Group[] }) {
  return (
    <Panel id="actions-heading" title="Quick actions">
      <div className="space-y-3.5 p-3 sm:p-4">
        {groups.map((g) => (
          <div key={g.title}>
            <p className="text-muted-foreground mb-1.5 text-xs font-medium">{g.title}</p>
            <ul className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-2">
              {g.actions.map((a) => (
                <li key={a.label} className="last:odd:col-span-2 md:last:odd:col-span-1 xl:last:odd:col-span-2">
                  <Link
                    href={a.href}
                    className="bg-card hover:bg-muted focus-visible:ring-ring flex min-h-11 items-center gap-2 rounded-md border px-3 py-1.5 text-[13px] leading-4 font-medium outline-none transition-colors focus-visible:ring-2 sm:min-h-9"
                  >
                    <Icon name={a.icon} className="text-muted-foreground size-4 shrink-0" />
                    {a.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </Panel>
  );
}
