/**
 * One place the "Go to" palette can take the user. Plain, serialisable data: the company layout builds these on the
 * server and hands them to the client palette as props.
 */
export interface Destination {
  /** Unique and stable (a source prefix plus a slug); never shown. */
  readonly id: string;
  /** What the user sees and types against. */
  readonly label: string;
  /** An internal path (one leading slash). External or protocol-relative links are refused at registration. */
  readonly href: string;
  /** A short context tag shown to the right of the label ("Company", "Report", ...). */
  readonly group: string;
  /** Extra words the user may type to find it ("people", "2fa", "F5"). */
  readonly keywords?: readonly string[];
}

/** The part of a destination the ranking looks at. */
export interface Rankable {
  readonly label: string;
  readonly keywords?: readonly string[];
}

/** True for a same-origin path: `/x`, never `//host`, `https://...`, `javascript:` or a backslash trick. */
export function isInternalHref(href: unknown): href is string {
  return typeof href === "string" && href.startsWith("/") && !href.startsWith("//") && !href.includes("\\");
}
