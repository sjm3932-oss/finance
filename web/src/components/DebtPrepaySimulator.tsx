"use client";

import { useMemo, useState } from "react";
import {
  comparePrepaymentAcrossDebts,
  formatMonthsKo,
  simulateDebtPrepayment,
} from "@/lib/debt-simulator";
import { REPAYMENT_METHOD_KO } from "@/lib/insights";
import { fmtCompactKrw, fmtKrw } from "@/lib/money";
import type { DebtRow } from "@/lib/portfolio";
import {
  Badge,
  Card,
  IconChevronDown,
  MetricTile,
  MoneyAmount,
  filterChipClass,
} from "@/components/ui";

const RATE_DELTAS = [
  { value: -1.0, label: "-1.0%p" },
  { value: -0.5, label: "-0.5%p" },
  { value: 0, label: "현재" },
  { value: 0.5, label: "+0.5%p" },
  { value: 1.0, label: "+1.0%p" },
] as const;

const QUICK_MAN_PRESETS = [500, 1000, 3000, 5000] as const;

function shortName(lender: string | null | undefined): string {
  const s = (lender || "").trim();
  if (!s) return "대출";
  return s.replace(/^한국장학재단\s*학자금대출\s*/, "학자금 ");
}

function sliderStepFor(principal: number): number {
  if (principal >= 100_000_000) return 1_000_000;
  if (principal >= 20_000_000) return 500_000;
  return 100_000;
}

export function DebtPrepaySimulator({
  debts,
  totalMonthlyPayment,
}: {
  debts: DebtRow[];
  totalMonthlyPayment: number;
}) {
  const activeDebts = useMemo(
    () =>
      debts
        .filter((d) => Number(d.principal || 0) > 0)
        .sort((a, b) => Number(b.principal || 0) - Number(a.principal || 0)),
    [debts]
  );

  const [expanded, setExpanded] = useState(true);
  const [selectedId, setSelectedId] = useState<string>(
    () => activeDebts[0]?.id || activeDebts[0]?.lender || ""
  );
  const [prepayKrw, setPrepayKrw] = useState<number>(() => {
    const firstBal = Number(activeDebts[0]?.principal || 0);
    if (firstBal >= 10_000_000) return 10_000_000;
    if (firstBal >= 1_000_000) return Math.round(firstBal / 2 / 100_000) * 100_000;
    return firstBal;
  });
  const [rateDelta, setRateDelta] = useState<number>(0);

  const selectedDebt = useMemo(() => {
    if (!activeDebts.length) return null;
    return (
      activeDebts.find((d) => (d.id || d.lender) === selectedId) || activeDebts[0]
    );
  }, [activeDebts, selectedId]);

  const maxPrincipal = Number(selectedDebt?.principal || 0);
  const clampedPrepay = Math.max(0, Math.min(maxPrincipal, prepayKrw));

  const sim = useMemo(() => {
    if (!selectedDebt) return null;
    return simulateDebtPrepayment(selectedDebt, clampedPrepay, {
      rateDeltaPct: rateDelta,
    });
  }, [selectedDebt, clampedPrepay, rateDelta]);

  const cross = useMemo(
    () =>
      activeDebts.length >= 2 && clampedPrepay > 0
        ? comparePrepaymentAcrossDebts(activeDebts, clampedPrepay)
        : { bestMonthlyDrop: null, bestAnnualInterest: null },
    [activeDebts, clampedPrepay]
  );

  if (!activeDebts.length || !selectedDebt || !sim) {
    return null;
  }

  const step = sliderStepFor(maxPrincipal);
  const prepayMan = Math.round(clampedPrepay / 10_000);
  const prepayPct =
    maxPrincipal > 0 ? Math.min(100, (clampedPrepay / maxPrincipal) * 100) : 0;

  const afterHouseholdMonthly = Math.max(
    0,
    Math.round(totalMonthlyPayment + sim.monthlyDelta)
  );
  const hasChange = clampedPrepay > 0 || rateDelta !== 0;

  const methodLabel =
    REPAYMENT_METHOD_KO[sim.method] || "원리금균등";

  function selectLoan(nextId: string) {
    setSelectedId(nextId);
    const nextLoan = activeDebts.find((d) => (d.id || d.lender) === nextId);
    if (nextLoan) {
      const bal = Number(nextLoan.principal || 0);
      if (prepayKrw > bal) setPrepayKrw(bal);
    }
  }

  const betterMonthlyOther =
    cross.bestMonthlyDrop &&
    cross.bestMonthlyDrop.debtId !== sim.debtId &&
    cross.bestMonthlyDrop.monthlyDelta < sim.monthlyDelta - 1_000
      ? cross.bestMonthlyDrop
      : null;

  const betterInterestOther =
    cross.bestAnnualInterest &&
    cross.bestAnnualInterest.debtId !== sim.debtId &&
    cross.bestAnnualInterest.annualInterestSaved > sim.annualInterestSaved + 10_000
      ? cross.bestAnnualInterest
      : null;

  return (
    <Card padding="lg" className="space-y-3.5">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="flex w-full items-start justify-between gap-2 text-left"
      >
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h2 className="text-[15px] font-extrabold tracking-tight text-ink">
              중도상환 · 월 원리금 시뮬레이터
            </h2>
          </div>
          <p className="mt-0.5 text-[11px] text-muted">
            대출 원금을 미리 갚거나 금리가 바뀔 때 월 납입금 변동을 바로 계산합니다.
          </p>
        </div>
        <IconChevronDown
          size={16}
          className={`mt-0.5 shrink-0 text-muted transition-transform ${
            expanded ? "rotate-180" : ""
          }`}
        />
      </button>

      {expanded ? (
        <div className="space-y-4 border-t border-line pt-3.5">
          {/* 1. Loan selector */}
          <div className="space-y-1.5">
            <label
              htmlFor="sim-debt-select"
              className="block text-[11px] font-bold text-muted"
            >
              대상 대출
            </label>
            {activeDebts.length > 1 ? (
              <select
                id="sim-debt-select"
                value={selectedDebt.id || selectedDebt.lender || ""}
                onChange={(e) => selectLoan(e.target.value)}
                className="w-full rounded-xl border border-line bg-surface-subtle px-3 py-2.5 text-sm font-extrabold text-ink"
              >
                {activeDebts.map((d) => {
                  const id = d.id || d.lender || "";
                  return (
                    <option key={id} value={id}>
                      {shortName(d.lender)} · 잔금 {fmtCompactKrw(d.principal)}원 · 연{" "}
                      {Number(d.interest_rate || 0)}%
                    </option>
                  );
                })}
              </select>
            ) : (
              <div className="rounded-xl bg-surface-subtle px-3 py-2.5 text-sm font-extrabold text-ink">
                {shortName(selectedDebt.lender)}
              </div>
            )}
            <p className="text-[11px] text-muted tabular-nums">
              현재 잔금 <strong className="sensitive-num text-ink">{fmtKrw(maxPrincipal)}</strong> ·
              연 {sim.currentRate}% · {methodLabel}
              {sim.remainingMonths ? ` · 잔여 약 ${formatMonthsKo(sim.remainingMonths)}` : ""}
            </p>
          </div>

          {/* 2. Prepayment amount controls */}
          <div className="space-y-2">
            <div className="flex items-baseline justify-between gap-2">
              <label
                htmlFor="sim-prepay-man"
                className="text-[11px] font-bold text-muted"
              >
                중도상환 금액
              </label>
              <span className="sensitive-num text-xs font-extrabold tabular-nums text-brand-dark">
                {clampedPrepay > 0
                  ? `${fmtKrw(clampedPrepay)} (${prepayPct.toFixed(0)}%)`
                  : "0원 (상환 없음)"}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <input
                  id="sim-prepay-man"
                  type="number"
                  min={0}
                  max={Math.ceil(maxPrincipal / 10_000)}
                  step={10}
                  value={prepayMan}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (!Number.isFinite(v) || v < 0) {
                      setPrepayKrw(0);
                      return;
                    }
                    setPrepayKrw(Math.min(maxPrincipal, Math.round(v * 10_000)));
                  }}
                  className="w-full rounded-xl border border-line bg-surface px-3 py-2 pr-12 text-sm font-extrabold tabular-nums text-ink"
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-muted">
                  만 원
                </span>
              </div>
            </div>

            <input
              type="range"
              min={0}
              max={maxPrincipal}
              step={step}
              value={clampedPrepay}
              aria-label="중도상환 금액 조절"
              onChange={(e) => setPrepayKrw(Number(e.target.value))}
              className="h-2 w-full cursor-pointer accent-brand"
            />

            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setPrepayKrw(0)}
                className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition press-card ${filterChipClass(
                  clampedPrepay === 0,
                  "ink"
                )}`}
              >
                0원
              </button>
              {QUICK_MAN_PRESETS.filter((m) => m * 10_000 < maxPrincipal).map(
                (man) => {
                  const krw = man * 10_000;
                  return (
                    <button
                      key={man}
                      type="button"
                      onClick={() => setPrepayKrw(krw)}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition press-card ${filterChipClass(
                        clampedPrepay === krw
                      )}`}
                    >
                      {man >= 1000 ? `${man / 1000}천만` : `${man}만`}
                    </button>
                  );
                }
              )}
              <button
                type="button"
                onClick={() => setPrepayKrw(maxPrincipal)}
                className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition press-card ${filterChipClass(
                  clampedPrepay === maxPrincipal && maxPrincipal > 0
                )}`}
              >
                전액 완납
              </button>
            </div>
          </div>

          {/* 3. Optional rate-change chips (for 대환/변동금리 check) */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-bold text-muted">
              <span>금리 변동 · 대환 시뮬레이션 (선택)</span>
              {rateDelta !== 0 ? (
                <span className="tabular-nums text-ink">
                  연 {sim.currentRate}% → 연 {sim.newRate.toFixed(2)}%
                </span>
              ) : null}
            </div>
            <div className="grid grid-cols-5 gap-1">
              {RATE_DELTAS.map((opt) => {
                const active = rateDelta === opt.value;
                return (
                  <button
                    key={opt.label}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setRateDelta(opt.value)}
                    className={`min-h-8 rounded-lg px-1 py-1 text-[11px] font-bold tabular-nums transition ${
                      active
                        ? "bg-ink text-surface shadow-sm"
                        : "bg-surface-subtle text-muted hover:text-ink"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4. Simulation Result Panel */}
          <div className="space-y-3 rounded-2xl border border-brand/25 bg-brand-soft/25 p-3.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] font-bold text-muted">
                  이 대출 월 예상 원리금 변화
                </div>
                <div className="mt-1 flex flex-wrap items-baseline gap-1.5 tabular-nums">
                  <MoneyAmount
                    amount={sim.before.monthlyTotal}
                    tone="muted"
                    className="text-sm line-through decoration-muted/60"
                  />
                  <span className="text-xs font-bold text-muted">→</span>
                  <MoneyAmount
                    amount={sim.after.monthlyTotal}
                    tone={sim.monthlyDelta < 0 ? "brand" : sim.monthlyDelta > 0 ? "up" : "ink"}
                    className="text-xl"
                  />
                </div>
              </div>
              {hasChange ? (
                <Badge
                  tone={
                    sim.isFullPayoff || sim.monthlyDelta < 0
                      ? "brand"
                      : sim.monthlyDelta > 0
                        ? "up"
                        : "neutral"
                  }
                  className="tabular-nums text-[11px]"
                >
                  {sim.isFullPayoff
                    ? "완납 ₩0"
                    : sim.monthlyDelta < 0
                      ? `월 -${fmtCompactKrw(Math.abs(sim.monthlyDelta))}원`
                      : sim.monthlyDelta > 0
                        ? `월 +${fmtCompactKrw(sim.monthlyDelta)}원`
                        : "변동 없음"}
                </Badge>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] font-semibold text-muted tabular-nums">
              <span className="sensitive-num">
                원금 {fmtCompactKrw(sim.before.monthlyPrincipal)} →{" "}
                <strong className="text-ink">
                  {fmtCompactKrw(sim.after.monthlyPrincipal)}
                </strong>
              </span>
              <span className="sensitive-num">
                이자 {fmtCompactKrw(sim.before.monthlyInterest)} →{" "}
                <strong className="text-ink">
                  {fmtCompactKrw(sim.after.monthlyInterest)}
                </strong>
              </span>
              <span className="sensitive-num">
                상환 후 잔금{" "}
                <strong className="text-ink">{fmtCompactKrw(sim.newPrincipal)}원</strong>
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-0.5">
              <MetricTile
                label="부부 전체 월 원리금"
                value={
                  <MoneyAmount
                    amount={afterHouseholdMonthly}
                    className="text-sm"
                  />
                }
                sub={
                  <span className="sensitive-num tabular-nums">
                    현재 {fmtCompactKrw(totalMonthlyPayment)}원
                  </span>
                }
                className="bg-surface"
              />
              <MetricTile
                label={
                  sim.totalInterestSaved !== null
                    ? "만기까지 총 이자 절감"
                    : "연간 이자 절감 (1년)"
                }
                value={
                  <MoneyAmount
                    amount={
                      sim.totalInterestSaved !== null
                        ? Math.abs(sim.totalInterestSaved)
                        : Math.abs(sim.annualInterestSaved)
                    }
                    prefix={
                      (sim.totalInterestSaved ?? sim.annualInterestSaved) > 0
                        ? "-"
                        : (sim.totalInterestSaved ?? sim.annualInterestSaved) < 0
                          ? "+"
                          : ""
                    }
                    tone={
                      (sim.totalInterestSaved ?? sim.annualInterestSaved) > 0
                        ? "brand"
                        : (sim.totalInterestSaved ?? sim.annualInterestSaved) < 0
                          ? "up"
                          : "muted"
                    }
                    className="text-sm"
                  />
                }
                sub={
                  <span className="sensitive-num tabular-nums">
                    {sim.annualInterestSaved >= 0
                      ? `연 약 ${fmtCompactKrw(sim.annualInterestSaved)}원 절감`
                      : `연 약 ${fmtCompactKrw(Math.abs(sim.annualInterestSaved))}원 증가`}
                  </span>
                }
                className="bg-surface"
              />
            </div>

            {/* Term-shortening alternative for equal_payment */}
            {sim.keepPaymentOption && sim.keepPaymentOption.monthsShortened > 0 ? (
              <div className="rounded-xl bg-surface px-3 py-2 text-[11px] leading-relaxed text-muted tabular-nums">
                월 납입금(
                <span className="sensitive-num font-bold text-ink">
                  {fmtCompactKrw(sim.before.monthlyTotal)}원
                </span>
                )을 그대로 유지하면 만기가{" "}
                <strong className="text-brand-dark">
                  약 {formatMonthsKo(sim.keepPaymentOption.monthsShortened)} 단축
                </strong>
                되고, 총 이자{" "}
                <strong className="sensitive-num text-ink">
                  {fmtCompactKrw(sim.keepPaymentOption.totalInterestSaved)}원
                </strong>
                을 아낄 수 있어요.
              </div>
            ) : null}

            {/* Cross-debt quick comparison hint */}
            {betterMonthlyOther || betterInterestOther ? (
              <div className="space-y-1.5 border-t border-line/70 pt-2.5">
                {betterMonthlyOther ? (
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="min-w-0 text-muted tabular-nums">
                      같은 금액으로{" "}
                      <strong className="text-ink">
                        {shortName(betterMonthlyOther.lender)}
                      </strong>{" "}
                      상환 시 월{" "}
                      <strong className="sensitive-num text-brand-dark">
                        -{fmtCompactKrw(Math.abs(betterMonthlyOther.monthlyDelta))}원
                      </strong>{" "}
                      감소
                    </span>
                    <button
                      type="button"
                      onClick={() => selectLoan(betterMonthlyOther.debtId)}
                      className="shrink-0 rounded-lg bg-surface px-2 py-1 text-[10px] font-extrabold text-brand ring-1 ring-line press-card"
                    >
                      보기
                    </button>
                  </div>
                ) : null}
                {betterInterestOther &&
                betterInterestOther.debtId !== betterMonthlyOther?.debtId ? (
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="min-w-0 text-muted tabular-nums">
                      이자 절감은{" "}
                      <strong className="text-ink">
                        {shortName(betterInterestOther.lender)}
                      </strong>
                      (연 {betterInterestOther.currentRate}%)가 가장 커요 (연{" "}
                      <strong className="sensitive-num text-brand-dark">
                        {fmtCompactKrw(betterInterestOther.annualInterestSaved)}원
                      </strong>
                      )
                    </span>
                    <button
                      type="button"
                      onClick={() => selectLoan(betterInterestOther.debtId)}
                      className="shrink-0 rounded-lg bg-surface px-2 py-1 text-[10px] font-extrabold text-brand ring-1 ring-line press-card"
                    >
                      보기
                    </button>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </Card>
  );
}
