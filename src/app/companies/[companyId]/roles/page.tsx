import type { Metadata } from "next";
import { Fragment } from "react";
import { notFound, redirect } from "next/navigation";
import { Icon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Grid, GridBody, GridHead, GridRow, GridTd, GridTh, TableScroll } from "@/components/ui/data-table";
import { PageHeader } from "@/components/ui/page-header";
import { getVerifiedUser } from "@/lib/auth/session.next.server";
import { PERMISSIONS, PERMISSION_LABELS, type Permission } from "@/lib/permissions";
import { getRolesView } from "@/modules/members";
import { cn } from "@/lib/utils";
import { CompanyNav } from "../../_components/company-nav";
import { RoleForm } from "./role-form";

export const metadata: Metadata = { title: "Roles" };

/** The area a permission belongs to (the part of its key before the dot), in the words a person would use. */
const AREAS: Readonly<Record<string, string>> = {
  accounts: "Chart of accounts",
  audit: "Audit log",
  company: "Company",
  fy: "Financial years",
  members: "Members",
  roles: "Roles",
  vouchers: "Vouchers",
};

const areaOf = (p: Permission) => p.split(".")[0] ?? p;

const panel = "bg-card rounded-lg border";

function memberCount(n: number) {
  return `${n} member${n === 1 ? "" : "s"}`;
}

/** The sticky first column must be opaque, and it follows the row highlight (the row is a `group`). */
const stickyCell =
  "bg-card group-hover:bg-[color-mix(in_oklab,var(--muted)_50%,var(--card))] sticky top-auto left-0 z-[5] border-r transition-colors";

/** An opaque tint for the area rows (the sticky first cell must not let the scrolled columns show through). */
const areaBg = "bg-[color-mix(in_oklab,var(--muted)_60%,var(--card))]";

/** `companyId` is a SELECTION HINT (tenant-input review TIR-002); membership and `roles.view` are verified in the database. */
export default async function RolesPage({ params }: { params: Promise<{ companyId: string }> }) {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const { companyId } = await params;
  const view = await getRolesView(user, companyId);
  if (!view) notFound();
  const canManage = view.permissions.includes("roles.manage");
  const customRoles = view.roles.filter((r) => !r.isSystem);
  const groups = [...new Set(PERMISSIONS.map(areaOf))].map((area) => ({
    area,
    permissions: PERMISSIONS.filter((p) => areaOf(p) === area),
  }));

  return (
    <div className="space-y-8">
      <div className="space-y-5">
        <PageHeader
          back={{ href: `/companies/${companyId}`, label: "Back to the company" }}
          title="Roles and permissions"
          description="System roles are fixed. The permissions they hold are provisional defaults chosen by the product team, not accounting rules, and will grow as features are added."
        />
        <CompanyNav companyId={companyId} permissions={view.permissions} current="/roles" />
      </div>

      <section aria-labelledby="roles-heading" className="space-y-3">
        <div className="space-y-1">
          <h2 id="roles-heading" className="text-[15px] font-semibold">
            Roles
          </h2>
          <p className="text-muted-foreground text-[13px]">
            Each column is a role. A tick means people with that role can do what the row says.
          </p>
        </div>
        <TableScroll label="Roles and permissions, scrollable" className="max-h-none">
          <Grid aria-labelledby="roles-heading" className="min-w-max">
            <GridHead>
              <tr>
                <GridTh className="sticky left-0 z-20 h-auto border-r py-2">Permission</GridTh>
                {view.roles.map((r) => (
                  <GridTh key={r.id} className="h-auto min-w-28 px-3 py-2 text-center align-bottom">
                    <span className="text-foreground block text-[13px] font-semibold">{r.name}</span>
                    <span className="block font-normal">{r.isSystem ? "System role" : "Custom role"}</span>
                    <span className="block font-normal">{memberCount(r.members)}</span>
                  </GridTh>
                ))}
              </tr>
            </GridHead>
            <GridBody>
              {groups.map((g) => (
                <Fragment key={g.area}>
                  <tr>
                    <GridTh
                      scope="rowgroup"
                      className={cn(
                        areaBg,
                        "text-foreground sticky top-auto left-0 z-[5] h-8 border-r text-[11px] font-semibold tracking-wide uppercase",
                      )}
                    >
                      {AREAS[g.area] ?? g.area}
                    </GridTh>
                    <td colSpan={view.roles.length} className={cn(areaBg, "border-b")} />
                  </tr>
                  {g.permissions.map((p) => (
                    <GridRow key={p} className="group hover:bg-muted/50">
                      <GridTh
                        scope="row"
                        className={cn(
                          stickyCell,
                          "text-foreground h-10 w-36 min-w-36 border-b px-3 text-[13px] font-normal whitespace-normal sm:w-80 sm:min-w-80",
                        )}
                      >
                        {PERMISSION_LABELS[p]}
                      </GridTh>
                      {view.roles.map((r) => (
                        <GridTd key={r.id} className="text-center align-middle">
                          {r.permissions.includes(p) ? (
                            <>
                              <Icon name="check" className="text-success mx-auto size-4" strokeWidth={2.5} />
                              <span className="sr-only">Allowed</span>
                            </>
                          ) : (
                            <>
                              <span aria-hidden="true" className="text-muted-foreground">
                                –
                              </span>
                              <span className="sr-only">Not allowed</span>
                            </>
                          )}
                        </GridTd>
                      ))}
                    </GridRow>
                  ))}
                </Fragment>
              ))}
            </GridBody>
          </Grid>
        </TableScroll>
      </section>

      {canManage && customRoles.length > 0 ? (
        <section aria-labelledby="custom-heading" className="space-y-3">
          <h2 id="custom-heading" className="text-[15px] font-semibold">
            Custom roles
          </h2>
          <ul className="space-y-2" aria-label="Custom roles">
            {customRoles.map((r) => (
              <li key={r.id}>
                <details className={cn("group", panel)}>
                  <summary className="focus-visible:ring-ring flex min-h-11 cursor-pointer list-none items-center gap-3 rounded-lg px-4 py-2 outline-none focus-visible:ring-2 [&::-webkit-details-marker]:hidden">
                    <Icon
                      name="chevron-right"
                      className="text-muted-foreground size-4 shrink-0 transition-transform group-open:rotate-90"
                    />
                    <span className="min-w-0 flex-1 text-[13px] font-medium break-words">Edit {r.name}</span>
                    <Badge variant="info">custom role</Badge>
                    <span className="text-muted-foreground hidden text-xs sm:inline">{memberCount(r.members)}</span>
                  </summary>
                  <div className="border-t px-4 py-4">
                    <RoleForm
                      companyId={companyId}
                      roleId={r.id}
                      name={r.name}
                      selected={r.permissions}
                      offered={view.permissions}
                    />
                  </div>
                </details>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {canManage ? (
        <section aria-labelledby="new-role-heading" className={panel}>
          <div className="space-y-1 border-b px-4 py-3">
            <h2 id="new-role-heading" className="text-[15px] font-semibold">
              Create a custom role
            </h2>
            <p className="text-muted-foreground text-[13px]">
              A role can only hold permissions you hold yourself, so nobody can grant more than they have.
            </p>
          </div>
          <div className="p-4">
            <RoleForm companyId={companyId} name="" selected={[]} offered={view.permissions} />
          </div>
        </section>
      ) : null}
    </div>
  );
}
