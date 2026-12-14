import type { Destination } from "./types";

/**
 * Destinations offered to every signed-in user, on every page. ("Sign out" is deliberately absent: it is a form
 * action, not a place to go to.) Company-specific destinations are added by the company layout.
 */
export const BASE_DESTINATIONS: readonly Destination[] = [
  {
    id: "base:companies",
    label: "Your companies",
    href: "/companies",
    group: "Companies",
    keywords: ["switch company", "companies", "home", "list"],
  },
  {
    id: "base:new-company",
    label: "New company",
    href: "/companies/new",
    group: "Companies",
    keywords: ["create company", "add company", "start"],
  },
  {
    id: "base:mfa",
    label: "Two-step verification",
    href: "/account/mfa",
    group: "Account",
    keywords: ["mfa", "2fa", "authenticator", "security", "totp", "account"],
  },
];
