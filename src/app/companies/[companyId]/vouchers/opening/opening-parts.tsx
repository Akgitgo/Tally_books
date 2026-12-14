import Link from "next/link";
import { Icon } from "@/components/icons";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { controlClass } from "@/components/ui/input";
import { formatInr, Money } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { OpeningNotice, OpeningVoucher, YearOption } from "@/modules/opening-balances";
import { numberLabel, readableDate } from "@/modules/vouchers";

/** "Journal J-1" for a posted voucher, "Journal (draft, no number yet)" for a draft. */
const voucherName = (v: OpeningVoucher): string =>
  v.number ? `Journal ${v.number}` : "Journal (draft, no number yet)";

/** A stored decimal string shown with Indian grouping; the string is never turned into a JavaScript number. */
function showAmount(text: string): string {
  const parsed = Money.tryParse(text);
  return parsed.ok ? formatInr(parsed.value, { symbol: true }) : text;
}

/**
 * What this screen is, how it works and the honest provisional notice, compact. The wording is deliberate: this is the
 * owner's interim working policy (D-055), not a Chartered Accountant ruling.
 */
export function Explainer({ voucherHref }: { voucherHref?: string }) {
  return (
    <section aria-labelledby="opening-how" className="bg-card overflow-hidden rounded-lg border">
      <div className="flex items-start gap-3 px-4 py-3">
        <Icon name="info" className="text-info mt-0.5 size-4 shrink-0" />
        <div className="min-w-0 space-y-2">
          <h2 id="opening-how" className="text-[15px] font-semibold">
            How opening balances work
          </h2>
          <ul className="text-muted-foreground grid gap-x-6 gap-y-2 text-[13px] leading-5 md:grid-cols-3">
            <li>
              <span className="text-foreground font-medium">What it is. </span>
              One journal voucher dated on the first day of the selected financial year. It sets the starting balance of
              each ledger.
            </li>
            <li>
              <span className="text-foreground font-medium">How it works. </span>
              Enter each ledger&rsquo;s balance on the debit <em>or</em> the credit side. Total debits and total credits
              must match before it can be posted.
            </li>
            <li>
              <span className="text-foreground font-medium">Corrections. </span>A posted voucher is never edited. If
              something is wrong, reverse it and enter a replacement from{" "}
              {voucherHref ? (
                <Link className="text-primary font-medium underline underline-offset-4" href={voucherHref}>
                  the voucher
                </Link>
              ) : (
                "the voucher"
              )}
              .
            </li>
          </ul>
        </div>
      </div>
      <p className="border-warning/30 bg-warning-soft flex items-start gap-2.5 border-t px-4 py-2.5 text-[13px] leading-5">
        <Icon name="alert" className="text-warning mt-0.5 size-4 shrink-0" />
        <span>
          <strong className="font-semibold">Provisional:</strong> opening balances are entered as a journal voucher
          until your Chartered Accountant confirms the rule. A difference between debits and credits is not accepted.
        </span>
      </p>
    </section>
  );
}

/**
 * The financial year of the opening balances and the voucher date that follows from it (its first day, fixed). With
 * more than one year a small GET form picks another (`?year=`): an explicit button, so the arrow keys of the list never
 * navigate by themselves. The year is only a selection among this company's own years.
 */
export function YearPanel({ years, year }: { years: readonly YearOption[]; year: YearOption }) {
  return (
    <section aria-label="Financial year and voucher date" className="bg-card rounded-lg border px-4 py-3">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        {years.length > 1 ? (
          <form method="get" className="flex flex-wrap items-end gap-2">
            <div className="space-y-1">
              <label htmlFor="opening-year" className="block text-xs font-medium">
                Financial year
              </label>
              <select
                id="opening-year"
                name="year"
                defaultValue={year.id}
                className={cn(controlClass, "h-11 w-auto max-w-full min-w-52 sm:h-9")}
              >
                {years.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.label} ({readableDate(y.startDate)} to {readableDate(y.endDate)}
                    {y.status === "locked" ? ", locked" : ""})
                  </option>
                ))}
              </select>
            </div>
            <button type="submit" className={cn(buttonVariants({ variant: "outline" }), "h-11 sm:h-9")}>
              Show
            </button>
          </form>
        ) : (
          <div className="space-y-1">
            <p className="text-xs font-medium">Financial year</p>
            <p className="text-sm font-medium">{year.label}</p>
          </div>
        )}
        <dl className="flex flex-wrap gap-x-8 gap-y-2">
          <div>
            <dt className="text-muted-foreground text-xs font-medium">Voucher date</dt>
            <dd className="text-sm font-medium tabular-nums">
              {readableDate(year.startDate)}{" "}
              <span className="text-muted-foreground text-xs font-normal">first day of the year, fixed</span>
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground text-xs font-medium">Year runs</dt>
            <dd className="text-sm tabular-nums">
              {readableDate(year.startDate)} to {readableDate(year.endDate)}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground text-xs font-medium">Status</dt>
            <dd>
              <Badge variant={year.status === "open" ? "success" : "neutral"}>
                {year.status === "open" ? (
                  <Icon name="check" className="size-3" />
                ) : (
                  <Icon name="lock" className="size-3" />
                )}
                {year.status === "open" ? "Open" : "Locked"}
              </Badge>
            </dd>
          </div>
        </dl>
      </div>
    </section>
  );
}

/** The confirmation shown once after the save action sent the person back (fixed words only). */
export function SavedNotice({ notice, voucher }: { notice: OpeningNotice; voucher: OpeningVoucher }) {
  return (
    <Alert variant="success" role="status">
      {notice === "posted" ? (
        <>
          <p className="font-medium">
            Opening balances posted as journal voucher {numberLabel(voucher.number)}. They are now part of your books.
          </p>
          <p className="text-muted-foreground text-xs">
            It can no longer be edited; a mistake is corrected by reversing it.
          </p>
        </>
      ) : (
        <p className="font-medium">
          Draft saved. It is not part of your books until it is posted: open it to complete the balances.
        </p>
      )}
    </Alert>
  );
}

/**
 * Shown INSTEAD of the entry form when the year already has opening balances, so nobody enters them twice. A draft links
 * to its editor so it can be completed; a posted voucher explains that corrections are a reversal plus a replacement.
 */
export function ExistingCard({
  base,
  year,
  vouchers,
  canEdit,
}: {
  base: string;
  year: YearOption;
  vouchers: readonly OpeningVoucher[];
  /** This person may create vouchers (so a draft is "completed", not just viewed). */
  canEdit: boolean;
}) {
  const posted = vouchers.some((v) => v.status === "posted");
  return (
    <section aria-labelledby="opening-existing" className="bg-card overflow-hidden rounded-lg border">
      <div className="flex items-start gap-3 px-4 py-3">
        {posted ? (
          <Icon name="check" className="text-success mt-0.5 size-4 shrink-0" />
        ) : (
          <Icon name="file-text" className="text-muted-foreground mt-0.5 size-4 shrink-0" />
        )}
        <div className="min-w-0">
          <h2 id="opening-existing" className="text-[15px] font-semibold">
            Opening balances already entered
          </h2>
          <p className="text-muted-foreground text-[13px]">
            {posted
              ? `Financial year ${year.label} already has opening balances, so they are not entered a second time.`
              : `Financial year ${year.label} already has an opening-balances draft, so a second one is not started.`}
          </p>
        </div>
      </div>
      <ul className="divide-y border-t">
        {vouchers.map((v) => (
          <li key={v.id} className="space-y-3 px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={v.status === "posted" ? "success" : "warning"}>
                  <Icon name={v.status === "posted" ? "check" : "file-text"} className="size-3" />
                  {v.status === "posted" ? "Posted" : "Draft"}
                </Badge>
                <span className="text-sm font-medium">{voucherName(v)}</span>
              </div>
              <Link
                href={`${base}/${v.id}`}
                className={cn(
                  buttonVariants({ variant: v.status === "draft" && canEdit ? "default" : "outline", size: "sm" }),
                  "h-10 sm:h-8",
                )}
              >
                {v.status === "draft"
                  ? canEdit
                    ? "Open the draft to complete it"
                    : "View the draft"
                  : "View the voucher"}
                <Icon name="arrow-right" className="size-3.5" />
              </Link>
            </div>
            <dl className="flex flex-wrap gap-x-8 gap-y-2">
              <div>
                <dt className="text-muted-foreground text-xs font-medium">Dated</dt>
                <dd className="text-sm tabular-nums">{readableDate(v.date)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground text-xs font-medium">Ledgers</dt>
                <dd className="text-sm tabular-nums">{v.lineCount}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground text-xs font-medium">Debit total</dt>
                <dd className="text-sm tabular-nums">{showAmount(v.totalDebit)}</dd>
              </div>
            </dl>
            <p className="text-muted-foreground text-[13px]">
              {v.status === "posted"
                ? "These balances are part of your books. A posted voucher is never edited: to correct it, reverse it and post a replacement from the voucher page; the original is kept."
                : "This is a draft, so it is not part of your books yet. Complete the balances and post it from the voucher page."}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Earlier opening balances of this year that were reversed: say so, and point at the voucher, without hiding the form. */
export function ReversedNote({ base, vouchers }: { base: string; vouchers: readonly OpeningVoucher[] }) {
  return (
    <Alert variant="info" role="status">
      <p className="font-medium">Earlier opening balances for this year were reversed.</p>
      <p className="text-muted-foreground text-[13px]">
        {vouchers.map((v, i) => (
          <span key={v.id}>
            {i > 0 ? ", " : ""}
            <Link className="text-primary font-medium underline underline-offset-4" href={`${base}/${v.id}`}>
              {voucherName(v)}
            </Link>
          </span>
        ))}{" "}
        {vouchers.length === 1 ? "is" : "are"} kept unchanged. You can create the replacement from the reversed voucher
        (&ldquo;Replace it&rdquo;), or enter the corrected opening balances below.
      </p>
    </Alert>
  );
}
