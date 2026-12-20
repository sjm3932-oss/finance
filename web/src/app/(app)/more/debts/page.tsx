import { loadDebtDashboard } from "@/lib/data-insights";
import { DEBT_KIND_KO } from "@/lib/insights";
import { SimpleBarChart } from "@/components/Charts";
import {
  Badge,
  Card,
  CardHeader,
  EmptyState,
  MetricTile,
  MoneyAmount,
  OwnerBadge,
  PageIntro,
} from "@/components/ui";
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
    <div className="space-y-4">
      <PageIntro
        subtitle="잔금 · 원금 상환 진행률 · 상환 이력"
        action={{ label: "납부·관리", href: "/record?tab=debt" }}
      />

      <Card padding="lg">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-bold text-muted">
            총 부채 잔금 · {data.debts.length}건
          </p>
          <span className="inline-flex items-center gap-1 rounded-full bg-brand-soft px-2.5 py-0.5 text-[11px] font-extrabold tabular-nums text-brand-dark">
            상환 {repaidPct.toFixed(1)}%
          </span>
        </div>

        <p className="mt-1.5 leading-tight">
          <MoneyAmount
            amount={data.total}
            tone={data.total > 0 ? "down" : "ink"}
            className="text-[30px]"
          />
        </p>

        {data.original > 0 ? (
          <div className="mt-3.5">
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-surface-subtle">
              <div
                className="h-full rounded-full bg-brand"
                style={{ width: `${repaidPct}%` }}
              />
            </div>
            <p className="mt-1.5 text-[11px] font-semibold text-muted tabular-nums">
              원금의 {repaidPct.toFixed(1)}% 상환 · 총 {data.txs.length}회 납부
            </p>
          </div>
        ) : null}

        <div className="mt-4 grid grid-cols-2 gap-2 border-t border-line pt-4">
          <MetricTile
            label="최초 원금"
            value={<MoneyAmount amount={data.original} className="text-[15px]" />}
          />
          <MetricTile
            label="갚은 원금"
            value={
              <MoneyAmount
                amount={data.repaid}
                tone="brand"
                className="text-[15px]"
              />
            }
          />
          <MetricTile
            label="누적 납부 이자"
            value={
              <MoneyAmount
                amount={data.totalInterestPaid}
                className="text-[15px]"
              />
            }
          />
          <MetricTile
            label="총 납입액"
            value={<MoneyAmount amount={data.totalPaid} className="text-[15px]" />}
          />
        </div>
      </Card>

      {data.byKind.length > 1 ? (
        <SimpleBarChart
          title="종류별 잔금"
          bars={data.byKind.map((k) => ({
            label: DEBT_KIND_KO[k.kind] || k.kind,
            value: k.value,
          }))}
        />
      ) : null}

      {data.debts.length ? (
        <Card padding="none" overflow>
          <CardHeader title="부채 상세" count={data.debts.length} />
          {data.debts.map((d) => {
            const bal = Number(d.principal || 0);
            const orig = Number(d.original_principal ?? bal);
            const repaid = Math.max(0, orig - bal);
            const pct = orig > 0 ? Math.min(100, (repaid / orig) * 100) : 0;
            const rate = Number(d.interest_rate || 0);
            const monthlyInterest = Math.round((bal * rate) / 100 / 12);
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
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[15px] font-extrabold tracking-tight text-ink">
                        {d.lender}
                      </span>
                      <OwnerBadge ownership={d.ownership} />
                    </div>
                    <div className="mt-0.5 text-xs text-muted tabular-nums">
                      {DEBT_KIND_KO[d.debt_kind || ""] || d.debt_kind} · 연{" "}
                      {rate}%
                      {d.due_date
                        ? ` · 만기 ${String(d.due_date).slice(0, 10)}`
                        : ""}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div>
                      <MoneyAmount amount={bal} className="text-[15px]" />
                    </div>
                    <div className="sensitive-num text-[11px] tabular-nums text-muted">
                      이달 이자≈{fmtKrw(monthlyInterest)}
                    </div>
                  </div>
                </div>

                {orig > 0 ? (
                  <div className="rounded-xl bg-surface-subtle p-3">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-bold text-muted">
                        상환 진행률
                      </span>
                      <span className="text-sm font-extrabold tabular-nums text-brand">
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
                        <div className="mt-0.5">
                          <MoneyAmount amount={repaid} className="text-xs" />
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] font-semibold text-muted">
                          최초 원금
                        </div>
                        <div className="mt-0.5">
                          <MoneyAmount amount={orig} className="text-xs" />
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] font-semibold text-muted">
                          누적 이자
                        </div>
                        <div className="mt-0.5">
                          <MoneyAmount
                            amount={debtInterestPaid}
                            className="text-xs"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                ) : null}

                {d.memo ? (
                  <p className="text-xs text-muted">{d.memo}</p>
                ) : null}

                {rates.length > 0 ? (
                  <div className="rounded-xl bg-surface-subtle px-3 py-2 text-[11px]">
                    <div className="font-bold text-muted">금리 변동 이력</div>
                    <div className="mt-1 space-y-1">
                      {rates.map((r, i) => (
                        <div
                          key={r.id || `${r.effective_date}-${i}`}
                          className="flex items-center justify-between gap-2 tabular-nums"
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
        </Card>
      ) : (
        <EmptyState
          message="등록된 부채가 없습니다."
          actionLabel="부채 등록하기"
          actionHref="/record?tab=debt"
        />
      )}

      <Card padding="none" overflow>
        <CardHeader
          title="상환 이력"
          right={
            <span className="text-xs font-semibold tabular-nums text-muted">
              총 {data.txs.length}건
            </span>
          }
        />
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
                    <span className="text-xs font-bold tabular-nums text-muted">
                      {String(t.tx_date).slice(0, 10)}
                    </span>
                    <Badge
                      tone={
                        isPrepay ? "brand" : isIncrease ? "up" : "neutral"
                      }
                    >
                      {isPrepay ? "중도상환" : isIncrease ? "차입" : "정기"}
                    </Badge>
                    <span className="truncate text-sm font-extrabold text-ink">
                      {label}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-2.5 gap-y-0.5 text-[11px] tabular-nums text-muted">
                    {data.debts.length > 1 && debt?.lender ? (
                      <span>{debt.lender}</span>
                    ) : null}
                    <span className="sensitive-num font-semibold text-ink">
                      원금 {fmtKrw(prin)}
                    </span>
                    <span className="sensitive-num">이자 {fmtKrw(intr)}</span>
                    {t.rate_used != null ? (
                      <span>연 {Number(t.rate_used)}%</span>
                    ) : null}
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <div>
                    <MoneyAmount
                      amount={Number(t.amount || 0)}
                      prefix={isIncrease ? "+" : "-"}
                      tone={isIncrease ? "up" : "ink"}
                      className="text-sm"
                    />
                  </div>
                  {t.balance_after != null ? (
                    <div className="sensitive-num text-[11px] tabular-nums text-muted">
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
      </Card>
    </div>
  );
}
