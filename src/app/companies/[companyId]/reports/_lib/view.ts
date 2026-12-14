import { Money } from "@/lib/money";
import { balanceParts, contraSide, formatAmount, type StatementClass } from "@/modules/reports";
import type { BalanceView } from "../_components/amount";

/**
 * A signed balance (decimal string) as the text a report shows: Indian digit grouping and its side. Pure shaping of
 * the module's own formatters; no arithmetic and no number is changed.
 */
export function balanceView(signed: string): BalanceView {
  const { amount, side } = balanceParts(signed);
  return { amount: formatAmount(amount), side };
}

/**
 * A NATURAL amount of the Profit and Loss or the Balance Sheet (income and liabilities: credits minus debits; assets
 * and expenses: debits minus credits) as text. A normal balance shows no marker; a contra balance (negative natural
 * amount) shows the amount without a minus sign and WITH the side it really falls on (Dr or Cr).
 */
export function naturalView(amount: string, nature: StatementClass): BalanceView {
  const money = Money.parse(amount);
  return { amount: formatAmount(money.abs().toString()), side: money.isNegative() ? contraSide(nature) : "" };
}

/** A formatted balance as one line of text: "1,23,456.00" or "20.00 Dr" (for the summary strips). */
export function viewText(view: BalanceView): string {
  return view.side === "" ? view.amount : `${view.amount} ${view.side}`;
}

/** The size of a signed amount, formatted (the word next to it, for example "Net loss", already says which way). */
export function sizeText(signed: string): string {
  return formatAmount(Money.parse(signed).abs().toString());
}
