/**
 * Log redaction (queue item Q3; build standard §3: "avoid logging passwords, tokens, financial secrets or
 * unnecessary personal data"). Pure functions, no I/O.
 *
 * Defence in depth, three layers:
 *  1. KEY-based: the value of a field whose NAME looks sensitive (password, token, authorization, cookie,
 *     api key, session, jwt, private key, otp, card, PAN/Aadhaar/IFSC/account number, e-mail, phone) or
 *     financial (amount, balance, debit, credit, total, price ...) is replaced entirely.
 *  2. TYPE-based: `Money` values are always replaced, whatever the key.
 *  3. VALUE-based: inside ANY string (messages included) JWTs, `Bearer ...`, credentials in URLs, secret
 *     query parameters and PAN-shaped values are masked.
 * Plus: strings are truncated, depth and size are bounded, cycles are broken, and the input is never mutated.
 *
 * Limits (honest): redaction is name- and pattern-based. A secret stored under an innocent key in a
 * free-form string that matches no pattern would NOT be caught. The rule of the codebase remains: do not
 * log secrets, request bodies or financial payloads; this module is the safety net, not the policy.
 */
import { Money } from "../money";

export const REDACTED = "[REDACTED]";
const MAX_STRING = 500;
const MAX_DEPTH = 6;
const MAX_ITEMS = 100;

const SENSITIVE_WORDS = new Set([
  "password",
  "passwd",
  "pwd",
  "secret",
  "token",
  "authorization",
  "auth",
  "cookie",
  "cookies",
  "apikey",
  "session",
  "jwt",
  "credential",
  "credentials",
  "private",
  "bearer",
  "otp",
  "cvv",
  "pan",
  "aadhaar",
  "aadhar",
  "ifsc",
  "iban",
  "card",
  "signature",
  "salt",
  "email",
  "phone",
  "mobile",
  "link", // one-time links (invitations, D-039)
]);
const FINANCIAL_WORDS = new Set([
  "amount",
  "amt",
  "balance",
  "debit",
  "credit",
  "total",
  "subtotal",
  "price",
  "gross",
  "net",
  "opening",
  "closing",
  "paise",
  "rupees",
  "salary",
]);
/** Compound spellings that do not split into words. */
const SENSITIVE_JOINED = [
  "apikey",
  "setcookie",
  "accesstoken",
  "refreshtoken",
  "idtoken",
  "clientsecret",
  "privatekey",
  "accountnumber",
  "accountno",
  "acctno",
  "servicerole",
  "sessionid",
];

function words(key: string): string[] {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w.toLowerCase());
}

/** Does this field NAME mean its value must not be logged? */
export function isSensitiveKey(key: string): boolean {
  const parts = words(key);
  const joined = parts.join("");
  if (SENSITIVE_JOINED.some((j) => joined.includes(j))) return true;
  return parts.some((w) => SENSITIVE_WORDS.has(w) || FINANCIAL_WORDS.has(w));
}

const JWT = /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g;
const BEARER = /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi;
const URL_CREDENTIALS = /([a-z][a-z0-9+.-]*:\/\/)([^/\s:@]+):([^/\s@]+)@/gi;
const SECRET_QUERY =
  /([?&](?:access_token|refresh_token|id_token|token|apikey|api_key|key|secret|password|code)=)[^&\s]+/gi;
/** One-time invitation links keep their token in the fragment; mask whatever follows `#t=` (D-039). */
const INVITE_LINK = /(\/invitations\/accept#t=)[A-Za-z0-9_-]+/g;
const PAN = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/g;
const AADHAAR = /\b[2-9][0-9]{3}[ -]?[0-9]{4}[ -]?[0-9]{4}\b/g;

/** Mask secret-shaped substrings and truncate. Applied to every string that reaches a log line. */
export function scrubString(text: string): string {
  let out = text
    .replace(JWT, REDACTED)
    .replace(BEARER, `Bearer ${REDACTED}`)
    .replace(URL_CREDENTIALS, `$1$2:${REDACTED}@`)
    .replace(SECRET_QUERY, `$1${REDACTED}`)
    .replace(INVITE_LINK, `$1${REDACTED}`)
    .replace(PAN, REDACTED)
    .replace(AADHAAR, REDACTED);
  if (out.length > MAX_STRING) out = `${out.slice(0, MAX_STRING)}...[truncated ${out.length - MAX_STRING} chars]`;
  return out;
}

/** JSON-safe, redacted deep copy of `value`. Never throws and never mutates its input. */
export function redact(value: unknown): unknown {
  return walk(value, 0, new WeakSet<object>());
}

function walk(value: unknown, depth: number, seen: WeakSet<object>): unknown {
  switch (typeof value) {
    case "string":
      return scrubString(value);
    case "number":
    case "boolean":
    case "undefined":
      return value;
    case "bigint":
      return REDACTED; // BigInt is how money is held internally; never log a raw one
    case "symbol":
      return "[Symbol]";
    case "function":
      return "[Function]";
    default:
      break;
  }
  if (value === null) return null;
  const obj = value as object;

  if (Money.isMoney(obj)) return `${REDACTED}:money`;
  if (obj instanceof Date) return Number.isNaN(obj.getTime()) ? "[Invalid Date]" : obj.toISOString();
  if (seen.has(obj)) return "[Circular]";
  if (depth >= MAX_DEPTH) return "[Truncated]";
  seen.add(obj);

  try {
    if (obj instanceof Error) {
      const out: Record<string, unknown> = { name: obj.name, message: scrubString(obj.message) };
      const code = (obj as { code?: unknown }).code;
      if (typeof code === "string" || typeof code === "number") out.code = code;
      if (obj.cause !== undefined) out.cause = walk(obj.cause, depth + 1, seen);
      if (typeof obj.stack === "string") out.stack = scrubString(obj.stack);
      return out;
    }
    if (Array.isArray(obj)) {
      const items = obj.slice(0, MAX_ITEMS).map((item) => walk(item, depth + 1, seen));
      if (obj.length > MAX_ITEMS) items.push(`[${obj.length - MAX_ITEMS} more items]`);
      return items;
    }
    if (obj instanceof Map || obj instanceof Set) return `[${obj.constructor.name} size=${obj.size}]`;

    const out: Record<string, unknown> = {};
    let count = 0;
    for (const key of Object.keys(obj)) {
      if (count++ >= MAX_ITEMS) {
        out["[more]"] = "[truncated]";
        break;
      }
      const entry = (obj as Record<string, unknown>)[key];
      out[key] = isSensitiveKey(key) ? REDACTED : walk(entry, depth + 1, seen);
    }
    return out;
  } finally {
    seen.delete(obj);
  }
}
