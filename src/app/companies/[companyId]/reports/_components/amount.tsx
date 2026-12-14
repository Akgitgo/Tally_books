import { cn } from "@/lib/utils";

/**
 * A balance for display: the amount is ALREADY formatted on the server (Indian grouping, from the decimal string), the
 * side is `Dr` (debit balance), `Cr` (credit balance) or empty (nothing owed either way). This file does no arithmetic
 * and imports nothing server-only, so the client Trial Balance table can use it too.
 */
export interface BalanceView {
  amount: string;
  side: "Dr" | "Cr" | "";
}

/** "1,23,456.00 Dr": the text stays one readable string; the Dr / Cr suffix sits in a fixed-width slot so the digits line up. */
export function Balance({ value, className }: { value: BalanceView; className?: string }) {
  return (
    <span
      className={cn("whitespace-nowrap tabular-nums", value.amount === "0.00" && "text-muted-foreground", className)}
    >
      {value.amount}{" "}
      <span className="text-muted-foreground inline-block w-[1.15rem] text-left text-[11px] font-medium">
        {value.side}
      </span>
    </span>
  );
}

/** A plain amount (no side), quiet when it is zero. */
export function Amount({ value, className }: { value: string; className?: string }) {
  return (
    <span className={cn("whitespace-nowrap tabular-nums", value === "0.00" && "text-muted-foreground", className)}>
      {value}
    </span>
  );
}
