import type { KgToken } from "@/lib/kg-errors";
import { Money } from "@/lib/money";
import type { FormState } from "../../_components/form-ui";

/**
 * Plain, client-safe shapes and helpers for the Parties screens. The pages (Server Components) compute these from the
 * module's data and pass them down as props; nothing here touches the server or a database. Money is only ever a
 * string, parsed by the `Money` module.
 */

/** A form's result. The forms keep what was typed in their own state, so a refusal never loses the person's input. */
export interface PartyFormState extends FormState {
  /** The fixed `kg_*` token behind `error`, so the form can offer the right next step (a link to Financial years). */
  token?: KgToken | null;
  /** A new party was created: its ledger id, so the form can link to it. */
  createdId?: string;
  /** Money was received or paid: the voucher (a draft has no number yet). */
  done?: { voucherId: string; number: string | null; label: string };
}
export const INITIAL_PARTY_FORM: PartyFormState = { error: null };

/** A group as the "where does it belong" picker needs it; `label` is its path ("Current Assets / Sundry Debtors"). */
export interface GroupOption {
  id: string;
  label: string;
}

/** A ledger as a picker needs it: `label` is its name, `hint` its group path. */
export interface AccountOption {
  id: string;
  label: string;
  hint: string;
}

export type KindValue = "customer" | "supplier";

/** A fixed message per kind of mistake; never echoes what was typed (it is financial data). */
export const AMOUNT_MESSAGES = {
  empty: "Enter the amount.",
  format: "Enter the amount in numbers only, for example 1500 or 1500.50 (no commas, spaces or symbols).",
  decimals: "An amount can have at most two decimal places (paise).",
  positive: "The amount must be greater than zero.",
  range: "That amount is too large.",
} as const;

/** What is wrong with a typed amount, or `null` when it is a positive amount with at most two decimals. */
export function amountProblem(text: string): string | null {
  const typed = text.trim();
  if (typed === "") return AMOUNT_MESSAGES.empty;
  const parsed = Money.tryParse(typed);
  if (!parsed.ok) {
    switch (parsed.error.code) {
      case "TOO_MANY_DECIMALS":
        return AMOUNT_MESSAGES.decimals;
      case "OUT_OF_RANGE":
        return AMOUNT_MESSAGES.range;
      case "NEGATIVE_ZERO":
        return AMOUNT_MESSAGES.positive;
      default:
        return AMOUNT_MESSAGES.format;
    }
  }
  return parsed.value.isPositive() ? null : AMOUNT_MESSAGES.positive;
}

/** The errors that mean "there is no (open) financial year for that date": the form links to the Financial years page. */
export function isFinancialYearProblem(token: KgToken | null | undefined): boolean {
  return token === "kg_no_financial_year" || token === "kg_fy_locked";
}

/** "Mehta & Sons" -> "MS": the first letter or digit of the first two words (symbols such as "&" are skipped). */
export function partyInitials(name: string): string {
  const words = name
    .split(/\s+/)
    .map((word) => word.replace(/[^\p{L}\p{N}]/gu, ""))
    .filter((word) => word !== "");
  const letters = words.slice(0, 2).map((word) => Array.from(word)[0] ?? "");
  return letters.join("").toLocaleUpperCase("en") || "?";
}

/** Whether a party's name or code contains what was typed in the search box (case-insensitive; empty matches all). */
export function matchesQuery(row: { name: string; code: string | null }, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (needle === "") return true;
  return row.name.toLowerCase().includes(needle) || (row.code ?? "").toLowerCase().includes(needle);
}
