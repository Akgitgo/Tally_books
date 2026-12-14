import { unstable_rethrow } from "next/navigation";
import type { ReactNode } from "react";
import { companyDestinations, PaletteDestinations, type Destination } from "@/components/command-palette";
import { CompanyBreadcrumbs } from "@/components/shell/company-breadcrumbs";
import { CompanySidebarContent } from "@/components/shell/company-sidebar";
import { MobileNav } from "@/components/shell/mobile-nav";
import { visibleNav } from "@/components/shell/nav-config";
import { getVerifiedUser } from "@/lib/auth/session.next.server";
import type { Permission } from "@/lib/permissions";
import { readInCompany } from "@/lib/tenant.server";
import { listMyCompanies } from "@/modules/companies";

interface Shell {
  permissions: readonly Permission[];
  companyName: string;
  /** The member's role name where the database shows it to them (system roles); `null` otherwise. */
  role: string | null;
}

/**
 * What the shell and the "Go to" palette need to know about the member that is signed in right now, or `null` when
 * there is nothing to show (signed out, not an active member, a malformed or unknown company, or an unexpected error).
 *
 * `companyIdHint` comes from the URL and is only a SELECTION HINT (reviewed and registered as TIR-005 in docs/tenant-input-reviews.md): `readInCompany` →
 * `withTenant` verifies an ACTIVE membership in the database before the permissions are read. A missing company, a
 * non-member, a suspended member or a malformed id all give the same `null` (nothing revealed, nothing thrown).
 * The permissions only decide which shortcuts and links are OFFERED; every page re-checks membership and permission
 * itself, and the database re-checks every write. The company name and role are read from the signed-in user's OWN
 * list of companies (`listMyCompanies`), matched by the hint: the hint selects, it never proves anything.
 */
async function loadShell(companyIdHint: string): Promise<Shell | null> {
  try {
    const user = await getVerifiedUser();
    if (!user) return null;
    const permissions = await readInCompany(user, companyIdHint, null, async (ctx) => [...ctx.permissions]);
    if (!permissions) return null;
    let companyName = "Company";
    let role: string | null = null;
    try {
      const mine = (await listMyCompanies(user)).find((c) => c.id === companyIdHint.toLowerCase());
      if (mine) {
        companyName = mine.name;
        role = mine.role;
      }
    } catch (error) {
      unstable_rethrow(error); // a failed name lookup must not take the page down: the shell shows a generic name
    }
    return { permissions, companyName, role };
  } catch (error) {
    unstable_rethrow(error); // Next.js control flow (e.g. the page's own redirect to two-step verification) passes through
    return null; // anything else: the page still renders and decides for itself
  }
}

/**
 * Wraps every page of a company in the application shell: a sticky sidebar from `lg` (an off-canvas drawer opened by
 * a "Menu" button below it), a breadcrumb trail and a content area up to 1400px wide. The pages render exactly what
 * they rendered before; the shell also registers the company's destinations with the "Go to" palette (mounted in the
 * root layout) while the user is inside the company. Without a verified membership the page is rendered as it is
 * (it ends in its own sign-in redirect or the same 404 a missing company gives), with no shell around it.
 */
export default async function CompanyLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ companyId: string }>;
}) {
  const { companyId } = await params;
  const shell = await loadShell(companyId);
  if (!shell) return <>{children}</>;

  const destinations: Destination[] = companyDestinations(companyId, shell.permissions);
  const sidebar = (
    <CompanySidebarContent
      companyId={companyId}
      companyName={shell.companyName}
      role={shell.role}
      groups={visibleNav(shell.permissions)}
    />
  );

  return (
    <>
      {destinations.length > 0 ? <PaletteDestinations source={`company:${companyId}`} items={destinations} /> : null}
      <a
        href="#page-content"
        className="sr-only focus:not-sr-only focus:absolute focus:top-14 focus:left-2 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:ring-2 focus:ring-ring"
      >
        Skip to page content
      </a>
      <div className="flex flex-1 items-stretch">
        <aside className="bg-card hidden w-60 shrink-0 border-r lg:block print:hidden">
          {/* 3rem = the top bar, 2.75rem = the one-line footer: the sidebar never slides under either at the page end. */}
          <div className="sticky top-12 h-[calc(100dvh-3rem-2.75rem)] overflow-y-auto overscroll-contain">
            {sidebar}
          </div>
        </aside>
        <div id="page-content" tabIndex={-1} className="min-w-0 flex-1 outline-none">
          <div className="mx-auto w-full max-w-[1400px] px-4 pt-4 pb-10 sm:px-6 lg:px-8 lg:pt-5">
            <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2 print:hidden">
              <MobileNav>{sidebar}</MobileNav>
              <CompanyBreadcrumbs companyId={companyId} companyName={shell.companyName} />
            </div>
            {children}
          </div>
        </div>
      </div>
    </>
  );
}
