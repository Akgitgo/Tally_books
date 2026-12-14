import type { VoucherChart } from "@/modules/dashboard";
import { Panel } from "./panel";

/**
 * Vouchers posted per month of the financial year: COUNTS, never amounts (nothing here says anything about profit,
 * income or expense: the chart's classification is provisional). One accessible SVG bar per month: the whole figure is
 * announced as one image with every number in its label, and each count is also printed above its bar. A bar's height is
 * an SVG attribute (no inline style), a share of the tallest bar.
 */
export function VoucherChartPanel({ chart }: { chart: VoucherChart }) {
  return (
    <Panel id="chart-heading" title="Vouchers posted per month">
      <figure className="p-4 sm:p-5">
        <figcaption className="text-muted-foreground mb-3 text-xs leading-5">
          Financial year {chart.yearLabel}: the <strong className="text-foreground font-semibold">number</strong> of
          posted vouchers in each month of the voucher date, counts and not amounts.
        </figcaption>
        <div
          role="img"
          aria-label={`Vouchers posted per month in ${chart.yearLabel}, counts and not amounts. ${chart.summary}`}
          className="flex items-end"
        >
          {chart.bars.map((b) => (
            <div key={b.key} className="flex min-w-0 flex-1 flex-col items-center gap-1 px-0.5 sm:px-1">
              <span className={`text-[11px] font-medium tabular-nums ${b.count === 0 ? "text-muted-foreground" : ""}`}>
                {b.count}
              </span>
              <div className="flex h-24 w-full items-end justify-center border-b">
                <svg
                  viewBox="0 0 10 100"
                  preserveAspectRatio="none"
                  className="h-full w-full max-w-9"
                  aria-hidden="true"
                >
                  <rect x="0" y={100 - b.height} width="10" height={b.height} className="fill-primary" />
                </svg>
              </div>
              <span className="text-muted-foreground text-[11px]">{b.label}</span>
            </div>
          ))}
        </div>
      </figure>
    </Panel>
  );
}
