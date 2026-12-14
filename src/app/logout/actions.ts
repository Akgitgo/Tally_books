"use server";

import { redirect } from "next/navigation";
import { getVerifiedUser, signOut } from "@/lib/auth/session.next.server";
import { logger } from "@/lib/logger.server";
import { recordUserEvent } from "@/modules/audit";

/** Revokes THIS session at the Auth server, clears both cookies, and returns to the sign-in page. */
export async function signOutAction(): Promise<void> {
  const user = await getVerifiedUser();
  if (user) {
    try {
      await recordUserEvent(user, "auth.sign_out"); // before the session is revoked; never blocks signing out
    } catch {
      logger.warn("audit.sign_out_event_failed");
    }
  }
  await signOut();
  redirect("/login");
}
