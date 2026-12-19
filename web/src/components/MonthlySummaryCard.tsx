import { SignedAmount, SignedPct } from "@/components/SignedValue";
import { fmtKrw } from "@/lib/money";
import type { MonthlySummary } from "@/lib/portfolio";

export function MonthlySummaryCard({ monthly }: { monthly: MonthlySummary }) {
  return (
    <section className="rounded-2xl border border-line bg-surface p-4 shadow-soft">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-base font-extrabold tracking-tight">이번 달 요약</h2>
        <span className="text-[11px] font-semibold text-muted tabular-nums">
          기준 {monthly.month_start}
        </span>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <div className="rounded-xl bg-canvas/70 px-3 py-2.5">
          <div className="text-[11px] font-semibold text-muted">월초 대비</div>
          <div className="mt-1 flex flex-wrap items-baseline gap-1">
            <SignedAmount amount={monthly.nw_change} className="text-sm" />
            <SignedPct value={monthly.nw_change_pct} className="text-[11px]" />
          </div>
        </div>
        <div className="rounded-xl bg-canvas/70 px-3 py-2.5">
          <div className="text-[11px] font-semibold text-muted">이달 실현손익</div>
          <div className="mt-1">
            <SignedAmount amount={monthly.realized_month} className="text-sm" />
          </div>
        </div>
      </div>
      {monthly.nw_start != null ? (
        <p className="mt-2.5 text-[11px] text-muted">
          월초 순자산{" "}
          <span className="sensitive-num font-bold tabular-nums text-ink">
            {fmtKrw(monthly.nw_start)}
          </span>
        </p>
      ) : null}
    </section>
  );
}
