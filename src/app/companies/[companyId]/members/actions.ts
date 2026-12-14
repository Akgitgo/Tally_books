"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getVerifiedUser } from "@/lib/auth/session.next.server";
import { changeMemberRole, setMemberStatus } from "@/modules/members";
import { createInvitation, inviteSchema, revokeInvitation } from "@/modules/invitations";
import type { FormState } from "../../_components/form-ui";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const refresh = (companyId: string) => {
  if (UUID.test(companyId)) revalidatePath(`/companies/${companyId.toLowerCase()}/members`);
};

/*
 * tenant-input review TIR-003: `companyId` is bound by the page and is only a selection HINT; the target `memberUserId`
 * / `roleId` / `invitationId` come from the member list (TIR-004): they identify the TARGET of an action, never the
 * actor. The database re-verifies the actor's active membership and permission, that the target belongs to THIS
 * company, and the no-escalation / no-self-change / last-owner rules.
 */

export async function changeRoleAction(companyId: string, _p: FormState, formData: FormData): Promise<FormState> {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const result = await changeMemberRole(
    user,
    companyId,
    String(formData.get("memberUserId")),
    String(formData.get("roleId")),
  );
  if (!result.ok) return { error: result.error };
  refresh(companyId);
  return { error: null, message: "Role updated." };
}

export async function setStatusAction(companyId: string, _p: FormState, formData: FormData): Promise<FormState> {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const result = await setMemberStatus(
    user,
    companyId,
    String(formData.get("memberUserId")),
    String(formData.get("status")),
  );
  if (!result.ok) return { error: result.error };
  refresh(companyId);
  return { error: null, message: formData.get("status") === "suspended" ? "Member suspended." : "Member reactivated." };
}

export async function inviteAction(companyId: string, _p: FormState, formData: FormData): Promise<FormState> {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const parsed = inviteSchema.safeParse({ email: formData.get("email"), roleId: formData.get("roleId") });
  if (!parsed.success) return { error: "Enter a valid e-mail address and choose a role." };
  const result = await createInvitation(user, companyId, parsed.data);
  if (!result.ok) return { error: result.error };
  refresh(companyId);
  return result.value.delivered
    ? { error: null, message: "Invitation sent." }
    : {
        error: null,
        message: "Invitation created. E-mail delivery is not enabled, so nothing was sent.",
        link: result.value.link,
      };
}

export async function revokeInvitationAction(companyId: string, _p: FormState, formData: FormData): Promise<FormState> {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const result = await revokeInvitation(user, companyId, String(formData.get("invitationId")));
  if (!result.ok) return { error: result.error };
  refresh(companyId);
  return { error: null, message: "Invitation revoked." };
}
