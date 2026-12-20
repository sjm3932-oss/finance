import { SignedAmount, SignedPct } from "@/components/SignedValue";
import { Card, MetricTile, MoneyAmount, SectionHeader } from "@/components/ui";
import type { MonthlySummary } from "@/lib/portfolio";

export function MonthlySummaryCard({ monthly }: { monthly: MonthlySummary }) {
  return (
    <Card>
      <SectionHeader
        title="이번 달 요약"
        action={
          <span className="text-[11px] font-semibold text-muted tabular-nums">
            기준 {monthly.month_start}
          </span>
        }
      />
      <div className="mt-3 grid grid-cols-2 gap-2.5">
        <MetricTile
          label="월초 대비"
          value={
            <div className="flex flex-wrap items-baseline gap-1">
              <SignedAmount amount={monthly.nw_change} className="text-sm" />
              <SignedPct value={monthly.nw_change_pct} className="text-[11px]" />
            </div>
          }
        />
        <MetricTile
          label="이달 실현손익"
          value={
            <SignedAmount amount={monthly.realized_month} className="text-sm" />
          }
        />
      </div>
      {monthly.nw_start != null ? (
        <p className="mt-2.5 text-[11px] text-muted">
          월초 순자산{" "}
          <MoneyAmount amount={monthly.nw_start} className="text-[11px]" />
        </p>
      ) : null}
    </Card>
  );
}
