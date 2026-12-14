import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { PAYMENT_STATUS_LABELS, type PaymentStatus } from "@/modules/invoices";
import { VOUCHER_STATUS_LABELS, type VoucherRef, type VoucherStatus } from "@/modules/vouchers";

const STATUS_VARIANT = { draft: "warning", posted: "success", discarded: "neutral" } as const;
const PAYMENT_VARIANT = { unpaid: "warning", partly_paid: "info", paid: "success" } as const;

/** The state of an invoice and how it is tied to others. Always words, never colour alone. */
export function InvoiceStateBadges({
  status,
  reversedBy,
  replaces,
  className,
}: {
  status: VoucherStatus;
  reversedBy: VoucherRef | null;
  replaces: VoucherRef | null;
  /** Layout hook: a table row keeps the badges on one line (`flex-nowrap`); elsewhere they wrap. */
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-center gap-1", className)}>
      <Badge variant={STATUS_VARIANT[status]}>{VOUCHER_STATUS_LABELS[status]}</Badge>
      {reversedBy ? <Badge variant="warning">Reversed</Badge> : null}
      {replaces ? <Badge variant="info">Replacement</Badge> : null}
    </div>
  );
}

/**
 * Unpaid / Partly paid / Paid, from the same oldest-first function as the ageing report. Nothing is shown for a draft, a
 * discarded or a reversed invoice (it has no payment status): the cell says so in words for a screen reader.
 */
export function PaymentBadge({ payment }: { payment: { status: PaymentStatus } | null }) {
  if (!payment) {
    return (
      <span className="text-muted-foreground">
        <span aria-hidden="true">—</span>
        <span className="sr-only">No payment status</span>
      </span>
    );
  }
  return <Badge variant={PAYMENT_VARIANT[payment.status]}>{PAYMENT_STATUS_LABELS[payment.status]}</Badge>;
}
