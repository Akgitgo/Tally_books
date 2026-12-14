import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/page-header";
import { getVerifiedUser } from "@/lib/auth/session.next.server";
import { listPendingInvitations } from "@/modules/invitations";
import { getMembersView } from "@/modules/members";
import { CompanyNav } from "../../_components/company-nav";
import { InviteForm, RevokeButton } from "./member-controls";
import { MembersTable, type MemberRow } from "./members-table";

export const metadata: Metadata = { title: "Members" };

const panel = "bg-card rounded-lg border";

/**
 * `companyId` is a SELECTION HINT (tenant-input review TIR-002): the membership and `members.view` are verified in
 * the database before anything is read; a missing company, a non-member and a missing permission are the same 404.
 */
export default async function MembersPage({ params }: { params: Promise<{ companyId: string }> }) {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const { companyId } = await params;
  const view = await getMembersView(user, companyId);
  if (!view) notFound();
  const canManage = view.permissions.includes("members.manage");
  const canInvite = view.permissions.includes("members.invite");
  const invitations = canInvite ? ((await listPendingInvitations(user, companyId)) ?? []) : [];
  // Offer only roles whose permissions the viewer holds (the database refuses the rest; this just avoids dead options).
  const assignable = view.roles.filter((r) => r.permissions.every((p) => view.permissions.includes(p)));
  const roleOptions = assignable.map((r) => ({ id: r.id, name: r.name }));

  const rows: MemberRow[] = view.members.map((m) => ({
    membershipId: m.membershipId,
    userId: m.userId,
    fullName: m.fullName,
    email: m.email,
    role: m.role,
    status: m.status,
    isSelf: m.userId === view.currentUserId,
    currentRoleId: view.roles.find((r) => r.name === m.role)?.id ?? null,
  }));

  return (
    <div className="space-y-8">
      <div className="space-y-5">
        <PageHeader
          back={{ href: `/companies/${companyId}`, label: "Back to the company" }}
          title="Members"
          description="The people who can open this company, and the role that decides what each of them can do."
        />
        <CompanyNav companyId={companyId} permissions={view.permissions} current="/members" />
      </div>

      <section aria-labelledby="members-heading" className="space-y-3">
        <h2 id="members-heading" className="text-[15px] font-semibold">
          People with access
        </h2>
        <MembersTable rows={rows} roles={roleOptions} companyId={companyId} canManage={canManage} />
      </section>

      {canInvite ? (
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <section aria-labelledby="invite-heading" className={panel}>
            <div className="space-y-1 border-b px-4 py-3">
              <h2 id="invite-heading" className="text-[15px] font-semibold">
                Invite someone
              </h2>
              <p className="text-muted-foreground text-[13px]">
                E-mail delivery is not enabled in this installation: you will get a one-time link to send yourself. The
                invited person needs an existing, verified account and must sign in with the invited e-mail address.
              </p>
            </div>
            <div className="p-4">
              <InviteForm companyId={companyId} roles={roleOptions} />
            </div>
          </section>

          <section aria-labelledby="pending-heading" className={panel}>
            <div className="border-b px-4 py-3">
              <h2 id="pending-heading" className="text-[15px] font-semibold">
                Pending invitations
              </h2>
            </div>
            {invitations.length === 0 ? (
              <p className="text-muted-foreground px-4 py-4 text-[13px]">No pending invitations.</p>
            ) : (
              <ul className="divide-y" aria-label="Pending invitations">
                {invitations.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-[13px]">
                    <span className="min-w-0 space-y-1">
                      <span className="block font-medium break-all">{i.email}</span>
                      <span className="text-muted-foreground flex flex-wrap items-center gap-2 text-xs">
                        <Badge variant="neutral">{i.roleName}</Badge>
                        <Badge variant={i.expired ? "warning" : "info"}>{i.expired ? "Expired" : "Pending"}</Badge>
                        {i.expired ? null : <span>expires {i.expiresAt}</span>}
                      </span>
                    </span>
                    <RevokeButton companyId={companyId} invitationId={i.id} email={i.email} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      ) : null}
    </div>
  );
}
