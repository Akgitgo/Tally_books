"use server";

import { getVerifiedUser } from "@/lib/auth/session.next.server";
import { acceptInvitation } from "@/modules/invitations";

export interface AcceptResult {
  error: string | null;
  companyId: string | null;
}

const INVALID: AcceptResult = {
  error: "This invitation is not valid for this account, has expired, or has already been used.",
  companyId: null,
};

/**
 * Redeem an invitation token for the SIGNED-IN user. The token arrives as the argument of this Server Action (a POST
 * body), never in a URL that a server could log. Every failure is the same message and the same result shape.
 */
export async function acceptInvitationAction(token: string): Promise<AcceptResult> {
  const user = await getVerifiedUser();
  if (!user) return INVALID;
  const result = await acceptInvitation(user, token);
  return result.ok ? { error: null, companyId: result.value } : INVALID;
}
