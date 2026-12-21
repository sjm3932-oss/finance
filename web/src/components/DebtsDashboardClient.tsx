"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  DEBT_KIND_KO,
  RATE_TYPE_KO,
  REPAYMENT_METHOD_KO,
} from "@/lib/insights";
import { estimateMonthlyDebtCashflow } from "@/lib/record";
import type { DebtRow } from "@/lib/portfolio";
import type {
  DebtKindSummary,
  DebtRateRow,
  DebtSummaryRow,
  DebtTxRow,
} from "@/lib/data-insights";
import { deleteDebtTransaction } from "@/lib/actions/record";
import { DebtPrepaySimulator } from "@/components/DebtPrepaySimulator";
import {
  Badge,
  Card,
  CardHeader,
  EmptyState,
  IconChevronDown,
  MetricTile,
  MoneyAmount,
  OwnerBadge,
  StatusBanner,
  filterChipClass,
} from "@/components/ui";
import { fmtKrw } from "@/lib/money";

export type DebtDashboardData = {
  debts: DebtRow[];
  txs: DebtTxRow[];
  rateHistory: DebtRateRow[];
  summaryByDebt: Record<string, DebtSummaryRow>;
  total: number;
  original: number;
  repaid: number;
  totalInterestPaid: number;
  totalPaid: number;
  totalPaymentCount: number;
  weightedAvgRate: number;
  estimatedMonthlyInterest: number;
  estimatedMonthlyPayment: number;
  byKind: DebtKindSummary[];
};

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

function shortLender(lender: string | null | undefined): string {
  const s = (lender || "").trim();
  if (!s) return "";
  return s.replace(/^한국장학재단\s*학자금대출\s*/, "학자금 ");
}

function DebtDetailItem({
  debt,
  summary,
  rates,
  onSelectHistory,
}: {
  debt: DebtRow;
  summary?: DebtSummaryRow;
  rates: DebtRateRow[];
  onSelectHistory: (debtId: string) => void;
}) {
  const bal = Number(debt.principal || 0);
  const orig = Number(debt.original_principal ?? bal);
  const repaid = Math.max(0, orig - bal);
  const pct = orig > 0 ? Math.min(100, (repaid / orig) * 100) : 0;
  const rate = Number(debt.interest_rate || 0);
  const cf = estimateMonthlyDebtCashflow(debt);
  const debtInterestPaid = summary?.total_interest_paid ?? 0;
  const paymentCount = summary?.payment_count ?? 0;
  const methodLabel =
    debt.repayment_method && REPAYMENT_METHOD_KO[debt.repayment_method]
      ? REPAYMENT_METHOD_KO[debt.repayment_method]
      : null;
  const rateTypeLabel =
    debt.rate_type && RATE_TYPE_KO[debt.rate_type]
      ? RATE_TYPE_KO[debt.rate_type]
      : null;

  return (
    <div className="space-y-3 border-b border-line px-4 py-4 last:border-b-0">
      <div className="flex justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[15px] font-extrabold tracking-tight text-ink">
              {debt.lender}
            </span>
            <OwnerBadge ownership={debt.ownership} />
            {rateTypeLabel ? (
              <Badge tone={debt.rate_type === "fixed" ? "brand" : "neutral"}>
                {rateTypeLabel}
              </Badge>
            ) : null}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted tabular-nums">
            <span>{DEBT_KIND_KO[debt.debt_kind || ""] || debt.debt_kind}</span>
            <span>· 연 {rate}%</span>
            {methodLabel ? <span>· {methodLabel}</span> : null}
            {debt.payment_day ? <span>· 매월 {debt.payment_day}일</span> : null}
            {debt.due_date ? (
              <span>· 만기 {String(debt.due_date).slice(0, 10)}</span>
            ) : null}
          </div>
          {debt.account_number ? (
            <div className="mt-0.5 text-[11px] tabular-nums text-muted">
              계좌 {debt.account_number}
              {paymentCount > 0 ? ` · ${paymentCount}회 납부` : ""}
            </div>
          ) : null}
        </div>
        <div className="shrink-0 text-right">
          <div>
            <MoneyAmount amount={bal} className="text-[15px]" />
          </div>
          <div className="sensitive-num text-[11px] tabular-nums text-muted">
            {cf.monthlyTotal > cf.monthlyInterest
              ? `월≈${fmtKrw(cf.monthlyTotal)}`
              : `이달 이자≈${fmtKrw(cf.monthlyInterest)}`}
          </div>
          {cf.monthlyTotal > cf.monthlyInterest ? (
            <div className="sensitive-num text-[10px] tabular-nums text-muted">
              이자≈{fmtKrw(cf.monthlyInterest)}
            </div>
          ) : null}
        </div>
      </div>

      {orig > 0 ? (
        <div className="rounded-xl bg-surface-subtle p-3">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-bold text-muted">상환 진행률</span>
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
                <MoneyAmount amount={debtInterestPaid} className="text-xs" />
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {debt.memo ? (
        <p className="text-xs leading-relaxed text-muted">{debt.memo}</p>
      ) : null}

      {rates.length > 1 ? (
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

      {debt.id && paymentCount > 0 ? (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => onSelectHistory(debt.id!)}
            className="text-[11px] font-bold text-brand hover:underline"
          >
            이 계좌 상환 이력 보기 ({paymentCount}건) →
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function DebtsDashboardClient({ data }: { data: DebtDashboardData }) {
  const router = useRouter();
  const historyRef = useRef<HTMLDivElement | null>(null);

  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>(
    {}
  );
  const [kindFilter, setKindFilter] = useState<string>("all");
  const [debtFilter, setDebtFilter] = useState<string>("all");
  const [historyMode, setHistoryMode] = useState<"list" | "monthly">("list");
  const [visibleCount, setVisibleCount] = useState<number>(20);
  const [confirmTxId, setConfirmTxId] = useState<string | null>(null);
  const [txMsg, setTxMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [deleting, startDelete] = useTransition();

  const repaidPct =
    data.original > 0 ? Math.min(100, (data.repaid / data.original) * 100) : 0;

  const debtMap = useMemo(
    () => new Map(data.debts.filter((d) => d.id).map((d) => [d.id!, d])),
    [data.debts]
  );

  const ratesByDebt = useMemo(() => {
    const m = new Map<string, DebtRateRow[]>();
    for (const r of data.rateHistory) {
      const list = m.get(r.debt_id) || [];
      list.push(r);
      m.set(r.debt_id, list);
    }
    return m;
  }, [data.rateHistory]);

  const groupedDebts = useMemo(() => {
    const byKind = new Map<string, DebtRow[]>();
    for (const d of data.debts) {
      const k = d.debt_kind || "other";
      const list = byKind.get(k) || [];
      list.push(d);
      byKind.set(k, list);
    }
    return data.byKind.map((summary) => ({
      summary,
      items: byKind.get(summary.kind) || [],
    }));
  }, [data.debts, data.byKind]);

  const filteredDebtsForSelect = useMemo(() => {
    if (kindFilter === "all") return data.debts;
    return data.debts.filter((d) => (d.debt_kind || "other") === kindFilter);
  }, [data.debts, kindFilter]);

  const filteredTxs = useMemo(() => {
    return data.txs.filter((t) => {
      if (debtFilter !== "all" && t.debt_id !== debtFilter) return false;
      if (kindFilter !== "all") {
        const d = debtMap.get(t.debt_id);
        if ((d?.debt_kind || "other") !== kindFilter) return false;
      }
      return true;
    });
  }, [data.txs, debtFilter, kindFilter, debtMap]);

  const monthlyGroups = useMemo(() => {
    const map = new Map<
      string,
      { month: string; count: number; amount: number; principal: number; interest: number }
    >();
    for (const t of filteredTxs) {
      const month = String(t.tx_date).slice(0, 7);
      const cur = map.get(month) || {
        month,
        count: 0,
        amount: 0,
        principal: 0,
        interest: 0,
      };
      cur.count += 1;
      const isInc = t.tx_type === "increase";
      if (!isInc) {
        cur.amount += Number(t.amount || 0);
        cur.principal += Number(t.principal_portion ?? 0);
        cur.interest += Number(t.interest_portion ?? 0);
      }
      map.set(month, cur);
    }
    return [...map.values()].sort((a, b) => b.month.localeCompare(a.month));
  }, [filteredTxs]);

  function jumpToDebtHistory(id: string) {
    const d = debtMap.get(id);
    setKindFilter(d?.debt_kind || "all");
    setDebtFilter(id);
    setHistoryMode("list");
    setVisibleCount(20);
    historyRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function handleDeleteTx(txId: string) {
    startDelete(async () => {
      const fd = new FormData();
      fd.set("tx_id", txId);
      const res = await deleteDebtTransaction(fd);
      setTxMsg({ ok: res.ok, text: res.message });
      setConfirmTxId(null);
      if (res.ok) router.refresh();
    });
  }

  const visibleTxs = filteredTxs.slice(0, visibleCount);
  const remainingTxs = Math.max(0, filteredTxs.length - visibleTxs.length);

  return (
    <div className="space-y-4">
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
              원금의 {repaidPct.toFixed(1)}% 상환 · 총{" "}
              {data.totalPaymentCount.toLocaleString("ko-KR")}회 납부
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
          <MetricTile
            label="가중평균 금리"
            value={
              <span className="text-[15px] font-extrabold tracking-tight tabular-nums text-ink">
                연 {data.weightedAvgRate.toFixed(2)}%
              </span>
            }
            sub={`이달 이자 ≈ ${fmtKrw(data.estimatedMonthlyInterest)}`}
          />
          <MetricTile
            label="월 예상 원리금"
            value={
              <MoneyAmount
                amount={data.estimatedMonthlyPayment}
                className="text-[15px]"
              />
            }
            sub="정기납입 합계"
          />
        </div>
      </Card>

      <DebtPrepaySimulator
        debts={data.debts}
        totalMonthlyPayment={data.estimatedMonthlyPayment}
      />

      {data.byKind.length > 1 ? (
        <Card>
          <h2 className="text-[15px] font-extrabold tracking-tight text-ink">
            종류별 잔금 비중
          </h2>
          <div className="mt-3 space-y-3">
            {data.byKind.map((k) => {
              const barPct = Math.max(k.pct, k.value > 0 ? 3 : 0);
              return (
                <div key={k.kind}>
                  <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-bold text-ink">
                        {DEBT_KIND_KO[k.kind] || k.kind}
                      </span>
                      <span className="text-[11px] text-muted tabular-nums">
                        {k.count}건 · {k.pct.toFixed(1)}% · 연{" "}
                        {k.weightedRate.toFixed(2)}%
                      </span>
                    </div>
                    <MoneyAmount amount={k.value} className="text-xs shrink-0" />
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-surface-subtle">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${barPct}%`,
                        background:
                          k.kind === "student" ? "var(--brand)" : "var(--down)",
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      ) : null}

      {data.debts.length ? (
        <div className="space-y-3">
          {groupedDebts.map(({ summary, items }) => {
            const kindLabel = DEBT_KIND_KO[summary.kind] || summary.kind;
            const isSingle = items.length === 1;
            const isOpen = isSingle || Boolean(expandedGroups[summary.kind]);
            const groupPct =
              summary.original > 0
                ? Math.min(100, (summary.repaid / summary.original) * 100)
                : 0;
            const groupInterestPaid = items.reduce(
              (s, d) =>
                s + (d.id ? data.summaryByDebt[d.id]?.total_interest_paid ?? 0 : 0),
              0
            );
            const groupPayCount = items.reduce(
              (s, d) =>
                s + (d.id ? data.summaryByDebt[d.id]?.payment_count ?? 0 : 0),
              0
            );

            if (isSingle) {
              const only = items[0];
              return (
                <Card key={summary.kind} padding="none" overflow>
                  <CardHeader
                    title={kindLabel}
                    count={1}
                    right={
                      <span className="text-xs font-semibold tabular-nums text-muted">
                        비중 {summary.pct.toFixed(1)}%
                      </span>
                    }
                  />
                  <DebtDetailItem
                    debt={only}
                    summary={only.id ? data.summaryByDebt[only.id] : undefined}
                    rates={only.id ? ratesByDebt.get(only.id) || [] : []}
                    onSelectHistory={jumpToDebtHistory}
                  />
                </Card>
              );
            }

            return (
              <Card key={summary.kind} padding="none" overflow>
                <div className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h2 className="text-[15px] font-extrabold tracking-tight text-ink">
                          {kindLabel}
                        </h2>
                        <Badge tone="brand">{items.length}계좌</Badge>
                        <span className="text-xs font-semibold tabular-nums text-muted">
                          비중 {summary.pct.toFixed(1)}%
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs tabular-nums text-muted">
                        평균 연 {summary.weightedRate.toFixed(2)}% · 월≈
                        {fmtKrw(summary.monthlyPayment)} · 총 {groupPayCount}회 납부
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <MoneyAmount amount={summary.value} className="text-[15px]" />
                      <div className="sensitive-num text-[11px] tabular-nums text-muted">
                        이자≈{fmtKrw(summary.monthlyInterest)}/월
                      </div>
                    </div>
                  </div>

                  {summary.original > 0 ? (
                    <div className="mt-3 rounded-xl bg-surface-subtle p-3">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xs font-bold text-muted">
                          그룹 상환 진행률
                        </span>
                        <span className="text-sm font-extrabold tabular-nums text-brand">
                          {groupPct.toFixed(1)}%
                        </span>
                      </div>
                      <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-surface ring-1 ring-line">
                        <div
                          className="h-full rounded-full bg-brand"
                          style={{ width: `${groupPct}%` }}
                        />
                      </div>
                      <div className="mt-2.5 grid grid-cols-3 gap-2 text-xs">
                        <div>
                          <div className="text-[10px] font-semibold text-muted">
                            갚은 원금
                          </div>
                          <div className="mt-0.5">
                            <MoneyAmount amount={summary.repaid} className="text-xs" />
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] font-semibold text-muted">
                            최초 원금
                          </div>
                          <div className="mt-0.5">
                            <MoneyAmount
                              amount={summary.original}
                              className="text-xs"
                            />
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] font-semibold text-muted">
                            누적 이자
                          </div>
                          <div className="mt-0.5">
                            <MoneyAmount
                              amount={groupInterestPaid}
                              className="text-xs"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : null}

                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() =>
                      setExpandedGroups((prev) => ({
                        ...prev,
                        [summary.kind]: !prev[summary.kind],
                      }))
                    }
                    className="mt-3 flex w-full items-center justify-center gap-1 rounded-xl bg-surface-subtle py-2 text-xs font-bold text-ink ring-1 ring-line transition hover:bg-canvas"
                  >
                    <span>
                      {isOpen
                        ? `개별 계좌 ${items.length}건 접기`
                        : `개별 계좌 ${items.length}건 펼치기`}
                    </span>
                    <IconChevronDown
                      size={14}
                      className={`transition-transform ${isOpen ? "rotate-180" : ""}`}
                    />
                  </button>
                </div>

                {isOpen ? (
                  <div className="border-t border-line bg-surface">
                    {items.map((d) => (
                      <DebtDetailItem
                        key={d.id || d.lender}
                        debt={d}
                        summary={d.id ? data.summaryByDebt[d.id] : undefined}
                        rates={d.id ? ratesByDebt.get(d.id) || [] : []}
                        onSelectHistory={jumpToDebtHistory}
                      />
                    ))}
                  </div>
                ) : null}
              </Card>
            );
          })}
        </div>
      ) : (
        <EmptyState
          message="등록된 부채가 없습니다."
          actionLabel="부채 등록하기"
          actionHref="/record?tab=debt"
        />
      )}

      <div ref={historyRef}>
        <Card padding="none" overflow>
          <CardHeader
            title="상환 이력"
            right={
              <span className="text-xs font-semibold tabular-nums text-muted">
                {filteredTxs.length.toLocaleString("ko-KR")}건
              </span>
            }
          />

          <div className="space-y-2.5 border-b border-line px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setKindFilter("all");
                    setDebtFilter("all");
                    setVisibleCount(20);
                  }}
                  className={`rounded-full px-3 py-1 text-xs font-bold transition ${filterChipClass(
                    kindFilter === "all" && debtFilter === "all"
                  )}`}
                >
                  전체
                </button>
                {data.byKind.map((k) => (
                  <button
                    key={k.kind}
                    type="button"
                    onClick={() => {
                      setKindFilter(k.kind);
                      setDebtFilter("all");
                      setVisibleCount(20);
                    }}
                    className={`rounded-full px-3 py-1 text-xs font-bold transition ${filterChipClass(
                      kindFilter === k.kind && debtFilter === "all"
                    )}`}
                  >
                    {DEBT_KIND_KO[k.kind] || k.kind}
                  </button>
                ))}
              </div>

              <div className="inline-flex rounded-lg bg-surface-subtle p-0.5 ring-1 ring-line">
                {(
                  [
                    ["list", "건별"],
                    ["monthly", "월별 합계"],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setHistoryMode(mode)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition ${
                      historyMode === mode
                        ? "bg-surface text-ink shadow-sm"
                        : "text-muted hover:text-ink"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {filteredDebtsForSelect.length > 1 ? (
              <select
                aria-label="계좌별 필터"
                value={debtFilter}
                onChange={(e) => {
                  setDebtFilter(e.target.value);
                  setVisibleCount(20);
                }}
                className="w-full rounded-xl border border-line bg-surface-subtle px-3 py-2 text-xs font-semibold text-ink outline-none focus:border-brand"
              >
                <option value="all">
                  {kindFilter === "all"
                    ? `모든 계좌 (${filteredDebtsForSelect.length}건)`
                    : `${DEBT_KIND_KO[kindFilter] || kindFilter} 전체 (${filteredDebtsForSelect.length}계좌)`}
                </option>
                {filteredDebtsForSelect.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.lender}
                  </option>
                ))}
              </select>
            ) : null}

            {txMsg ? (
              <StatusBanner tone={txMsg.ok ? "success" : "error"}>
                {txMsg.text}
              </StatusBanner>
            ) : null}
          </div>

          {historyMode === "monthly" ? (
            <>
              {monthlyGroups.map((m) => (
                <div
                  key={m.month}
                  className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 last:border-b-0"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-extrabold tabular-nums text-ink">
                        {m.month}
                      </span>
                      <Badge tone="neutral">{m.count}건</Badge>
                    </div>
                    <div className="mt-0.5 flex flex-wrap gap-x-2.5 text-[11px] tabular-nums text-muted">
                      <span className="sensitive-num font-semibold text-ink">
                        원금 {fmtKrw(m.principal)}
                      </span>
                      <span className="sensitive-num">
                        이자 {fmtKrw(m.interest)}
                      </span>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <MoneyAmount amount={m.amount} prefix="-" className="text-sm" />
                  </div>
                </div>
              ))}
              {!monthlyGroups.length ? (
                <p className="px-4 py-8 text-center text-sm text-muted">
                  해당 조건의 상환 이력이 없습니다.
                </p>
              ) : null}
            </>
          ) : (
            <>
              {visibleTxs.map((t, idx) => {
                const debt = debtMap.get(t.debt_id);
                const isIncrease = t.tx_type === "increase";
                const label = txLabel(t.tx_type, t.memo);
                const isPrepay = label.includes("중도상환");
                const prin = Number(t.principal_portion ?? 0);
                const intr = Number(t.interest_portion ?? 0);
                const isConfirming = t.id && confirmTxId === t.id;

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
                          {debtFilter === "all" && debt?.lender ? (
                            <span className="font-semibold text-muted">
                              {shortLender(debt.lender)}
                            </span>
                          ) : null}
                          <span className="sensitive-num font-semibold text-ink">
                            원금 {fmtKrw(prin)}
                          </span>
                          <span className="sensitive-num">
                            이자 {fmtKrw(intr)}
                          </span>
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
                        {t.id ? (
                          <div className="mt-1">
                            {isConfirming ? (
                              <div className="inline-flex items-center gap-1.5 text-[11px]">
                                <button
                                  type="button"
                                  disabled={deleting}
                                  onClick={() => handleDeleteTx(t.id!)}
                                  className="font-extrabold text-up hover:underline disabled:opacity-50"
                                >
                                  삭제 확인
                                </button>
                                <button
                                  type="button"
                                  disabled={deleting}
                                  onClick={() => setConfirmTxId(null)}
                                  className="font-semibold text-muted hover:text-ink"
                                >
                                  취소
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmTxId(t.id!)}
                                className="text-[10px] font-semibold text-muted/70 hover:text-up"
                              >
                                삭제
                              </button>
                            )}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              })}

              {remainingTxs > 0 ? (
                <div className="p-3">
                  <button
                    type="button"
                    onClick={() => setVisibleCount((c) => c + 30)}
                    className="w-full rounded-xl bg-surface-subtle py-2.5 text-xs font-extrabold text-ink ring-1 ring-line transition hover:bg-canvas"
                  >
                    더 보기 (남은 {remainingTxs.toLocaleString("ko-KR")}건)
                  </button>
                </div>
              ) : null}

              {!filteredTxs.length ? (
                <p className="px-4 py-8 text-center text-sm text-muted">
                  기록된 상환 이력이 없습니다.
                </p>
              ) : null}
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
