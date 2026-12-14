import { createHash, randomBytes } from "node:crypto";

/**
 * Invitation tokens (D-039). 32 random bytes from the operating system's CSPRNG, base64url (43 characters, 256 bits).
 * Only the SHA-256 is ever stored or sent to the database; the token itself exists in the inviter's one-time link
 * and nowhere else. A plain fast hash is right for a 256-bit random secret (no dictionary to attack).
 */
export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export interface InvitationToken {
  token: string;
  hash: Buffer;
}

export function hashInvitationToken(token: string): Buffer {
  return createHash("sha256").update(token, "utf8").digest();
}

export function generateInvitationToken(): InvitationToken {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashInvitationToken(token) };
}

export function isWellFormedToken(value: unknown): value is string {
  return typeof value === "string" && TOKEN_PATTERN.test(value);
}

/** The path the invitee opens. The token is in the URL FRAGMENT, which browsers never send to a server, so it stays
 *  out of access logs, proxies and the Referer header; the accept page moves it into a POST body. */
export function invitationLink(token: string, origin: string | undefined): string {
  const path = `/invitations/accept#t=${token}`;
  return origin ? `${origin.replace(/\/$/, "")}${path}` : path;
}
