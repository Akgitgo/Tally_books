import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { CASH_AND_BANK_GROUPS, partiesText, type MoneyPosition, type PartyBalance } from "@/modules/dashboard";
import { companyHref, plain, rupees, sided } from "./format";
import { Note, Panel, PanelLink } from "./panel";

const AMOUNT = "tabular-nums whitespace-nowrap";
const ROW_LINK =
  "focus-visible:ring-ring min-w-0 truncate rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2";

/** A signed balance with its Dr/Cr suffix in a fixed-width slot, so a column of balances lines up. */
function Balance({ signed }: { signed: string }) {
  const { amount, side } = sided(signed);
  return (
    <span className={`${AMOUNT} inline-flex items-baseline justify-end gap-1`}>
      {amount}
      <span className="text-muted-foreground inline-block w-4 text-left text-xs">{side}</span>
    </span>
  );
}

function CashAndBankSection({
  companyId,
  cash,
  canManage,
}: {
  companyId: string;
  cash: MoneyPosition["cashAndBank"];
  canManage: boolean;
}) {
  const accounts = companyHref(companyId, "/accounts");
  if (cash.groupCount === 0 || cash.ledgerCount === 0) {
    return (
      <div className="p-4 sm:p-5">
        <EmptyState
          title="No cash or bank ledgers yet."
          action={
            <Link href={accounts} className={buttonVariants({ variant: "outline" })}>
              Open Accounts
            </Link>
          }
        >
          {cash.groupCount === 0
            ? `Your chart has no group named ${CASH_AND_BANK_GROUPS[0]} or ${CASH_AND_BANK_GROUPS[1]} yet. `
            : `There is no ledger under ${CASH_AND_BANK_GROUPS[0]} or ${CASH_AND_BANK_GROUPS[1]} yet. `}
          {canManage
            ? cash.groupCount === 0
              ? "Load the starter chart or add one of those groups, then put your cash and bank ledgers in it and post vouchers: their balances appear here."
              : "Add your cash and bank ledgers there and post vouchers: their balances appear here."
            : "An Owner or Accountant can set this up; the balances then appear here."}
        </EmptyState>
      </div>
    );
  }
  const total = sided(cash.total, true);
  const more = cash.ledgerCount - cash.ledgers.length;
  return (
    <div className="grid gap-5 p-4 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)] sm:gap-8 sm:p-5">
      <div className="min-w-0">
        <p className="text-muted-foreground text-[13px] font-medium">Cash and bank</p>
        <p className="mt-1 flex flex-wrap items-baseline gap-x-1.5 text-2xl font-semibold tracking-tight">
          <span className={AMOUNT}>{total.amount}</span>
          <span className="text-muted-foreground text-sm font-medium">{total.side}</span>
        </p>
        <p className="text-muted-foreground mt-1 text-xs">
          {cash.ledgerCount === 1 ? "1 ledger" : `${cash.ledgerCount} ledgers`} added together
        </p>
      </div>
      <div className="min-w-0">
        <ul aria-label="Cash and bank ledgers, largest balance first" className="divide-y">
          {cash.ledgers.map((l) => (
            <li key={l.id} className="flex min-h-10 items-center justify-between gap-3 text-[13px]">
              <Link href={`${companyHref(companyId, "/reports/ledger")}?ledgerId=${l.id}`} className={ROW_LINK}>
                {l.name}
              </Link>
              <Balance signed={l.balance} />
            </li>
          ))}
        </ul>
        {more > 0 ? (
          <Note className="mt-1">
            And {more} more {more === 1 ? "ledger" : "ledgers"}, included in the total.
          </Note>
        ) : null}
      </div>
    </div>
  );
}

function PartyList({ companyId, rows, label }: { companyId: string; rows: PartyBalance[]; label: string }) {
  if (rows.length === 0) return null;
  return (
    <ul aria-label={label} className="mt-2 divide-y">
      {rows.map((p) => (
        <li key={p.id} className="flex min-h-9 items-center justify-between gap-3 text-[13px]">
          <Link href={companyHref(companyId, `/parties/${p.id}`)} className={ROW_LINK}>
            {p.name}
          </Link>
          <span className={AMOUNT}>{plain(p.amount)}</span>
        </li>
      ))}
    </ul>
  );
}

function PartiesSection({ companyId, parties }: { companyId: string; parties: MoneyPosition["parties"] }) {
  const partiesHref = companyHref(companyId, "/parties");
  if (parties.partyCount === 0) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 sm:px-5">
        <p className="text-muted-foreground text-[13px]">
          No customers or suppliers yet, so there is nothing to receive or pay.
        </p>
        <PanelLink href={partiesHref}>Open Parties</PanelLink>
      </div>
    );
  }
  const settled = parties.receiveCount === 0 && parties.payCount === 0;
  const share = parties.receiveShare;
  return (
    <div className="space-y-4 p-4 sm:p-5">
      {settled ? (
        <p className="text-muted-foreground text-[13px]">
          Every one of your {partiesText(parties.partyCount)} is settled: nothing to receive and nothing to pay.
        </p>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 sm:gap-8">
          <div className="min-w-0">
            <p className="text-muted-foreground flex items-center gap-2 text-[13px] font-medium">
              <span aria-hidden="true" className="bg-success size-2.5 rounded-sm" />
              To receive
            </p>
            <p className={`${AMOUNT} mt-1 text-xl font-semibold tracking-tight`}>{rupees(parties.toReceive)}</p>
            <p className="text-muted-foreground mt-0.5 text-xs">
              {parties.receiveCount === 0 ? "Nobody owes you right now" : `From ${partiesText(parties.receiveCount)}`}
            </p>
            <PartyList companyId={companyId} rows={parties.topReceive} label="Largest amounts to receive" />
          </div>
          <div className="min-w-0">
            <p className="text-muted-foreground flex items-center gap-2 text-[13px] font-medium">
              <span aria-hidden="true" className="bg-warning size-2.5 rounded-sm" />
              To pay
            </p>
            <p className={`${AMOUNT} mt-1 text-xl font-semibold tracking-tight`}>{rupees(parties.toPay)}</p>
            <p className="text-muted-foreground mt-0.5 text-xs">
              {parties.payCount === 0 ? "You owe nobody right now" : `To ${partiesText(parties.payCount)}`}
            </p>
            <PartyList companyId={companyId} rows={parties.topPay} label="Largest amounts to pay" />
          </div>
        </div>
      )}
      {share !== null ? (
        <svg
          role="img"
          aria-label={`To receive is ${share}% and to pay is ${100 - share}% of the two totals added together.`}
          viewBox="0 0 100 6"
          preserveAspectRatio="none"
          className="h-2 w-full overflow-hidden rounded-sm"
        >
          <rect x="0" y="0" width="100" height="6" className="fill-muted" />
          <rect x="0" y="0" width={share} height="6" className="fill-success" />
          <rect x={share} y="0" width={100 - share} height="6" className="fill-warning" />
        </svg>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <Note>Posted vouchers only, counted exactly as on the Parties screen.</Note>
        <PanelLink href={partiesHref}>View parties</PanelLink>
      </div>
    </div>
  );
}

/**
 * What the books say about money right now. Cash and bank is a PROVISIONAL grouping (by group NAME), and the screen
 * says so; to receive and to pay are the Parties screen's own totals.
 */
export function MoneyPositionPanel({
  companyId,
  money,
  canManage,
}: {
  companyId: string;
  money: MoneyPosition;
  canManage: boolean;
}) {
  const cashFilled = money.cashAndBank.groupCount > 0 && money.cashAndBank.ledgerCount > 0;
  return (
    <Panel id="money-heading" title="Money position">
      <CashAndBankSection companyId={companyId} cash={money.cashAndBank} canManage={canManage} />
      {cashFilled ? (
        <Note className="border-t px-4 py-2.5 sm:px-5">
          Groups named {CASH_AND_BANK_GROUPS[0]} and {CASH_AND_BANK_GROUPS[1]} (account classifications are
          provisional). Posted vouchers only. Dr means a debit balance, Cr a credit balance.
        </Note>
      ) : null}
      <div className="border-t">
        <PartiesSection companyId={companyId} parties={money.parties} />
      </div>
    </Panel>
  );
}
