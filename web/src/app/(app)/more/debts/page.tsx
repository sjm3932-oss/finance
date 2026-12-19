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
    data.original > 0 ? Math.min(100, (data.repaid / data.original) * 100) : 0;

  const debtMap = new Map(
    data.debts.filter((d) => d.id).map((d) => [d.id!, d])
  );
  const ratesByDebt = new Map<string, typeof data.rateHistory>();
  for (const r of data.rateHistory) {
    const list = ratesByDebt.get(r.debt_id) || [];
    list.push(r);
    ratesByDebt.set(r.debt_id, list);
  }
  const txsByDebt = new Map<string, typeof data.txs>();
  for (const t of data.txs) {
    const list = txsByDebt.get(t.debt_id) || [];
    list.push(t);
    txsByDebt.set(t.debt_id, list);
  }

  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight">부채</h1>
          <p className="mt-1 text-sm text-muted">
            잔금 · 원금 상환 진행률 · 상환 이력
          </p>
        </div>
        <Link
          href="/record?tab=debt"
          className="rounded-xl bg-brand px-3 py-2 text-xs font-extrabold text-white"
        >
          납부·관리
        </Link>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-2xl border border-line bg-surface px-3 py-3 shadow-soft">
          <div className="text-[11px] font-semibold text-muted">총 잔금</div>
          <div className="mt-1 text-sm font-extrabold">{fmtKrw(data.total)}</div>
          <div className="mt-0.5 text-[11px] text-muted">
            최초 {fmtKrw(data.original)}
          </div>
        </div>
        <div className="rounded-2xl border border-line bg-surface px-3 py-3 shadow-soft">
          <div className="text-[11px] font-semibold text-muted">상환 진행률</div>
          <div className="mt-1 text-sm font-extrabold text-brand">
            {repaidPct.toFixed(1)}%
          </div>
          <div className="mt-0.5 text-[11px] text-muted">
            {data.debts.length}건 · 상환 {data.txs.length}회
          </div>
        </div>
        <div className="rounded-2xl border border-line bg-surface px-3 py-3 shadow-soft">
          <div className="text-[11px] font-semibold text-muted">갚은 원금</div>
          <div className="mt-1 text-sm font-extrabold">{fmtKrw(data.repaid)}</div>
          <div className="mt-0.5 text-[11px] text-muted">
            원금의 {repaidPct.toFixed(1)}% 상환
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
          const debtTxs = d.id ? txsByDebt.get(d.id) || [] : [];
          const debtInterestPaid = debtTxs.reduce(
            (s, t) => s + Number(t.interest_portion || 0),
            0
          );

          return (
            <div
              key={d.id || d.lender}
              className="space-y-3 border-b border-line px-4 py-4 last:border-b-0"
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
                    이달 이자≈{fmtKrw(monthlyInterest)}
                  </div>
                </div>
              </div>

              {orig > 0 ? (
                <div className="rounded-xl bg-canvas p-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-bold text-muted">
                      상환 진행률
                    </span>
                    <span className="text-sm font-extrabold text-brand">
                      {pct.toFixed(1)}%
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-surface ring-1 ring-line">
                    <div
                      className="h-full rounded-full bg-brand"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="mt-2.5 grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <div className="text-[10px] font-semibold text-muted">
                        갚은 원금
                      </div>
                      <div className="mt-0.5 font-extrabold text-ink">
                        {fmtKrw(repaid)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-semibold text-muted">
                        최초 원금
                      </div>
                      <div className="mt-0.5 font-extrabold text-ink">
                        {fmtKrw(orig)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-semibold text-muted">
                        누적 이자
                      </div>
                      <div className="mt-0.5 font-extrabold text-ink">
                        {fmtKrw(debtInterestPaid)}
                      </div>
                    </div>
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

      <section className="overflow-hidden rounded-2xl border border-line bg-surface shadow-soft">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <span className="text-sm font-extrabold">상환 이력</span>
          <span className="text-xs font-semibold text-muted">
            총 {data.txs.length}건
          </span>
        </div>
        {data.txs.map((t, idx) => {
          const debt = debtMap.get(t.debt_id);
          const isIncrease = t.tx_type === "increase";
          const label = txLabel(t.tx_type, t.memo);
          const isPrepay = label.includes("중도상환");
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
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                        isPrepay
                          ? "bg-brand-soft text-brand-dark"
                          : "bg-canvas text-muted ring-1 ring-line"
                      }`}
                    >
                      {isPrepay ? "중도상환" : isIncrease ? "차입" : "정기"}
                    </span>
                    <span className="truncate text-sm font-extrabold">
                      {label}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-2.5 gap-y-0.5 text-[11px] text-muted">
                    {data.debts.length > 1 && debt?.lender ? (
                      <span>{debt.lender}</span>
                    ) : null}
                    <span className="font-semibold text-ink">
                      원금 {fmtKrw(prin)}
                    </span>
                    <span>이자 {fmtKrw(intr)}</span>
                    {t.rate_used != null ? (
                      <span>연 {Number(t.rate_used)}%</span>
                    ) : null}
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
        {!data.txs.length ? (
          <p className="px-4 py-8 text-center text-sm text-muted">
            기록된 상환 이력이 없습니다.
          </p>
        ) : null}
      </section>
    </div>
  );
}
