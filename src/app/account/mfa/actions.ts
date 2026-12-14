"use server";

import { redirect } from "next/navigation";
import { completeMfa, getVerifiedUser, startMfaEnrollment } from "@/lib/auth/session.next.server";
import { safeNextPath } from "@/lib/safe-next";

export interface EnrollResult {
  error: string | null;
  factorId: string | null;
  /** The seed, shown once to the signed-in user (never stored by us, never logged). */
  secret: string | null;
}

/** Begin enrolment: returns the TOTP seed ONCE for the signed-in user to add to an authenticator app. */
export async function startEnrollmentAction(): Promise<EnrollResult> {
  if (!(await getVerifiedUser())) redirect("/login");
  const e = await startMfaEnrollment();
  return e
    ? { error: null, factorId: e.factorId, secret: e.secret }
    : { error: "Two-step verification could not be started. Try again.", factorId: null, secret: null };
}

export interface VerifyState {
  error: string | null;
}

/**
 * Check a 6-digit code for the user's own factor. On success the session cookies are replaced with the upgraded (aal2)
 * tokens and the user continues to `next` (only a known in-app path, open-redirect guard). Every failure is the same
 * message: it never says whether the code, the factor or the service was at fault.
 */
export async function verifyMfaAction(
  factorId: string,
  next: string,
  _previous: VerifyState,
  formData: FormData,
): Promise<VerifyState> {
  if (!(await getVerifiedUser())) redirect("/login");
  const code = String(formData.get("code") ?? "")
    .replace(/\s+/g, "")
    .trim();
  if (!(await completeMfa(factorId, code))) {
    return { error: "That code was not accepted. Check the code in your authenticator app and try again." };
  }
  redirect(safeNextPath(next));
}
