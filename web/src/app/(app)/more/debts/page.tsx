import Link from "next/link";
import { loadDebtDashboard } from "@/lib/data-insights";
import { DEBT_KIND_KO } from "@/lib/insights";
import { OWNERSHIP_KO } from "@/lib/portfolio";
import { SimpleBarChart } from "@/components/Charts";
import { fmtKrw } from "@/lib/money";

export const dynamic = "force-dynamic";

function txLabel(txType: string, memo: string | null): string {
  if (memo && memo.trim()) return memo.trim();
  switch (txType) {
    case "payment":
      return "원리금 납부";
    case "repayment":
    case "decrease":
      return "원금 상환";
    case "increase":
      return "추가 차입";
    case "interest":
      return "이자";
    default:
      return txType;
  }
}

export default async function DebtsPage() {
  const data = await loadDebtDashboard(null);
  const repaidPct =
    data.original > 0 ? (data.repaid / data.original) * 100 : 0;

  const debtMap = new Map(
    data.debts.filter((d) => d.id).map((d) => [d.id!, d])
  );
  const ratesByDebt = new Map<string, typeof data.rateHistory>();
  for (const r of data.rateHistory) {
    const list = ratesByDebt.get(r.debt_id) || [];
    list.push(r);
    ratesByDebt.set(r.debt_id, list);
  }

  return (
    <div className="space-y-5">
      <div>
        <p className="text-xs font-bold text-muted">
          <Link href="/more/net-worth" className="text-brand">
            순자산
          </Link>{" "}
          / 부채
        </p>
        <h1 className="mt-1 text-xl font-extrabold tracking-tight">부채</h1>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-2xl border border-line bg-surface px-3 py-3 shadow-soft">
          <div className="text-[11px] font-semibold text-muted">총 잔금</div>
          <div className="mt-1 text-sm font-extrabold">{fmtKrw(data.total)}</div>
          <div className="mt-0.5 text-[11px] text-muted">{data.debts.length}건</div>
        </div>
        <div className="rounded-2xl border border-line bg-surface px-3 py-3 shadow-soft">
          <div className="text-[11px] font-semibold text-muted">최초 원금</div>
          <div className="mt-1 text-sm font-extrabold">
            {fmtKrw(data.original)}
          </div>
          <div className="mt-0.5 text-[11px] text-muted">
            상환율 {repaidPct.toFixed(1)}%
          </div>
        </div>
        <div className="rounded-2xl border border-line bg-surface px-3 py-3 shadow-soft">
          <div className="text-[11px] font-semibold text-muted">누적 상환 원금</div>
          <div className="mt-1 text-sm font-extrabold">{fmtKrw(data.repaid)}</div>
          <div className="mt-0.5 text-[11px] text-muted">
            상환 {data.txs.length}회
          </div>
        </div>
        <div className="rounded-2xl border border-line bg-surface px-3 py-3 shadow-soft">
          <div className="text-[11px] font-semibold text-muted">누적 납부 이자</div>
          <div className="mt-1 text-sm font-extrabold">
            {fmtKrw(data.totalInterestPaid)}
          </div>
          <div className="mt-0.5 text-[11px] text-muted">
            총 납입 {fmtKrw(data.totalPaid)}
          </div>
        </div>
      </div>

      {data.byKind.length > 1 ? (
        <SimpleBarChart
          title="종류별 잔금"
          bars={data.byKind.map((k) => ({
            label: DEBT_KIND_KO[k.kind] || k.kind,
            value: k.value,
          }))}
        />
      ) : null}

      <section className="overflow-hidden rounded-2xl border border-line bg-surface shadow-soft">
        <div className="border-b border-line px-4 py-3 text-sm font-extrabold">
          부채 상세
        </div>
        {data.debts.map((d) => {
          const bal = Number(d.principal || 0);
          const orig = Number(d.original_principal ?? bal);
          const repaid = Math.max(0, orig - bal);
          const pct = orig > 0 ? Math.min(100, (repaid / orig) * 100) : 0;
          const rate = Number(d.interest_rate || 0);
          const monthlyInterest = Math.round((bal * rate) / 100 / 12);
          const ownLabel = OWNERSHIP_KO[d.ownership || "joint"] || d.ownership;
          const rates = d.id ? ratesByDebt.get(d.id) || [] : [];

          return (
            <div
              key={d.id || d.lender}
              className="space-y-2.5 border-b border-line px-4 py-3.5 last:border-b-0"
            >
              <div className="flex justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-extrabold">{d.lender}</span>
                    {ownLabel ? (
                      <span className="rounded-md bg-canvas px-1.5 py-0.5 text-[10px] font-bold text-muted ring-1 ring-line">
                        {ownLabel}
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-0.5 text-xs text-muted">
                    {DEBT_KIND_KO[d.debt_kind || ""] || d.debt_kind} · 연 {rate}%
                    {d.due_date ? ` · 만기 ${String(d.due_date).slice(0, 10)}` : ""}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-sm font-extrabold">{fmtKrw(bal)}</div>
                  <div className="text-[11px] text-muted">
                    월 이자≈{fmtKrw(monthlyInterest)}
                  </div>
                </div>
              </div>

              {orig > 0 ? (
                <div>
                  <div className="flex justify-between text-[11px] text-muted">
                    <span>
                      상환 {fmtKrw(repaid)} / {fmtKrw(orig)}
                    </span>
                    <span className="font-bold text-ink">{pct.toFixed(1)}%</span>
                  </div>
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-canvas">
                    <div
                      className="h-full rounded-full bg-brand"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              ) : null}

              {d.memo ? (
                <p className="text-xs text-muted">{d.memo}</p>
              ) : null}

              {rates.length > 0 ? (
                <div className="rounded-xl bg-canvas px-3 py-2 text-[11px]">
                  <div className="font-bold text-muted">금리 변동 이력</div>
                  <div className="mt-1 space-y-1">
                    {rates.map((r, i) => (
                      <div
                        key={r.id || `${r.effective_date}-${i}`}
                        className="flex items-center justify-between gap-2"
                      >
                        <span className="text-muted">
                          {String(r.effective_date).slice(0, 10)}
                          {r.memo ? ` · ${r.memo}` : ""}
                        </span>
                        <span className="shrink-0 font-extrabold text-ink">
                          연 {Number(r.interest_rate)}%
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          );
        })}
        {!data.debts.length ? (
          <p className="px-4 py-8 text-center text-sm text-muted">
            등록된 부채가 없습니다.
          </p>
        ) : null}
      </section>

      {data.txs.length > 0 ? (
        <section className="overflow-hidden rounded-2xl border border-line bg-surface shadow-soft">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <span className="text-sm font-extrabold">상환 이력</span>
            <span className="text-xs font-semibold text-muted">
              {data.txs.length}건
            </span>
          </div>
          {data.txs.map((t, idx) => {
            const debt = debtMap.get(t.debt_id);
            const isIncrease = t.tx_type === "increase";
            const prin = Number(t.principal_portion ?? 0);
            const intr = Number(t.interest_portion ?? 0);
            return (
              <div
                key={t.id || `${t.tx_date}-${idx}`}
                className="border-b border-line px-4 py-3 last:border-b-0"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-bold text-muted">
                        {String(t.tx_date).slice(0, 10)}
                      </span>
                      <span className="text-sm font-extrabold">
                        {txLabel(t.tx_type, t.memo)}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-muted">
                      {data.debts.length > 1 && debt?.lender
                        ? `${debt.lender} · `
                        : ""}
                      원금 {fmtKrw(prin)} · 이자 {fmtKrw(intr)}
                      {t.rate_used != null ? ` · 연 ${Number(t.rate_used)}%` : ""}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div
                      className={`text-sm font-extrabold ${
                        isIncrease ? "text-up" : "text-ink"
                      }`}
                    >
                      {isIncrease ? "+" : "-"}
                      {fmtKrw(Number(t.amount || 0))}
                    </div>
                    {t.balance_after != null ? (
                      <div className="text-[11px] text-muted">
                        잔금 {fmtKrw(Number(t.balance_after))}
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
            );
          })}
        </section>
      ) : null}

      <p className="text-xs text-muted">
        납부·중도상환·이자율 변경은{" "}
        <Link href="/record?tab=debt" className="font-semibold text-brand">
          기록 → 부채
        </Link>
      </p>
    </div>
  );
}
