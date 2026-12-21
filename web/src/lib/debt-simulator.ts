import { parseIsoDate, todayKst } from "@/lib/dates";
import type { DebtRow } from "@/lib/portfolio";
import { estimateMonthlyDebtCashflow } from "@/lib/record";

export type DebtSimulationResult = {
  debtId: string;
  lender: string;
  method: string;
  currentPrincipal: number;
  prepayAmount: number;
  newPrincipal: number;
  currentRate: number;
  newRate: number;
  remainingMonths: number | null;
  isFullPayoff: boolean;
  before: {
    monthlyTotal: number;
    monthlyPrincipal: number;
    monthlyInterest: number;
  };
  after: {
    monthlyTotal: number;
    monthlyPrincipal: number;
    monthlyInterest: number;
  };
  monthlyDelta: number; // negative means reduction (e.g. -120000)
  monthlyInterestDelta: number;
  annualInterestSaved: number;
  totalInterestSaved: number | null;
  keepPaymentOption: {
    newMonths: number;
    monthsShortened: number;
    totalInterestSaved: number;
  } | null;
};

export type CrossDebtComparison = {
  bestMonthlyDrop: DebtSimulationResult | null;
  bestAnnualInterest: DebtSimulationResult | null;
};

/** Standard fixed-rate level monthly payment (원리금균등 PMT). */
export function calcEqualPayment(
  principal: number,
  annualRatePct: number,
  months: number
): number {
  if (principal <= 0 || months <= 0) return 0;
  const r = Math.max(0, annualRatePct) / 100 / 12;
  if (r <= 0) return principal / months;
  const factor = Math.pow(1 + r, -months);
  return (principal * r) / (1 - factor);
}

/** Remaining months needed to pay off `principal` with fixed monthly payment `payment`. */
export function calcMonthsToPayoff(
  principal: number,
  annualRatePct: number,
  payment: number
): number | null {
  if (principal <= 0) return 0;
  if (payment <= 0) return null;
  const r = Math.max(0, annualRatePct) / 100 / 12;
  if (r <= 0) return Math.ceil(principal / payment);
  const monthlyInterest = principal * r;
  if (payment <= monthlyInterest) return null;
  const n = -Math.log(1 - monthlyInterest / payment) / Math.log(1 + r);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.max(1, Math.ceil(n));
}

export function estimateRemainingMonths(
  debt: Pick<
    DebtRow,
    "principal" | "interest_rate" | "repayment_method" | "monthly_payment" | "due_date"
  >,
  todayIso = todayKst()
): number | null {
  const bal = Math.max(0, Number(debt.principal || 0));
  if (bal <= 0) return 0;

  // 1. Prefer explicit maturity date when in the future
  if (debt.due_date) {
    const dueParts = parseIsoDate(String(debt.due_date).slice(0, 10));
    const curParts = parseIsoDate(todayIso);
    if (dueParts && curParts) {
      let months = (dueParts[0] - curParts[0]) * 12 + (dueParts[1] - curParts[1]);
      if (dueParts[2] > curParts[2]) months += 1;
      if (months >= 1) return months;
    }
  }

  // 2. Fallback: infer from configured monthly payment
  const configured = Math.max(0, Number(debt.monthly_payment || 0));
  const method = debt.repayment_method || "equal_payment";
  if (configured > 0) {
    if (method === "equal_principal") {
      return Math.max(1, Math.ceil(bal / configured));
    }
    if (method === "equal_payment") {
      return calcMonthsToPayoff(bal, Number(debt.interest_rate || 0), configured);
    }
  }

  return null;
}

export function simulateDebtPrepayment(
  debt: DebtRow,
  rawPrepayKrw: number,
  opts?: { rateDeltaPct?: number; todayIso?: string }
): DebtSimulationResult {
  const todayIso = opts?.todayIso || todayKst();
  const P = Math.max(0, Number(debt.principal || 0));
  const prepay = Math.max(0, Math.min(P, Math.round(Number(rawPrepayKrw) || 0)));
  const newP = Math.max(0, P - prepay);
  const currentRate = Math.max(0, Number(debt.interest_rate || 0));
  const rateDelta = Number(opts?.rateDeltaPct || 0);
  const newRate = Math.max(0, Number((currentRate + rateDelta).toFixed(4)));
  const method = debt.repayment_method || "equal_payment";
  const remainingMonths = estimateRemainingMonths(debt, todayIso);

  // Baseline monthly payment
  let before = estimateMonthlyDebtCashflow(debt);
  const configured = Math.max(0, Number(debt.monthly_payment || 0));
  if (
    P > 0 &&
    configured === 0 &&
    remainingMonths !== null &&
    remainingMonths > 0
  ) {
    const i0 = currentRate / 100 / 12;
    const mi = Math.round(P * i0);
    if (method === "equal_payment") {
      const mt = Math.round(calcEqualPayment(P, currentRate, remainingMonths));
      before = {
        monthlyInterest: Math.min(mi, mt),
        monthlyPrincipal: Math.max(0, mt - mi),
        monthlyTotal: mt,
      };
    } else if (method === "equal_principal") {
      const mp = Math.round(P / remainingMonths);
      before = {
        monthlyInterest: mi,
        monthlyPrincipal: mp,
        monthlyTotal: mp + mi,
      };
    }
  }

  const isFullPayoff = P > 0 && newP <= 0;
  const i0 = currentRate / 100 / 12;
  const i1 = newRate / 100 / 12;

  let afterTotal = 0;
  let afterPrincipal = 0;
  let afterInterest = 0;

  if (P > 0 && newP > 0) {
    afterInterest = Math.round(newP * i1);
    if (method === "bullet") {
      afterPrincipal = 0;
      afterTotal = afterInterest;
    } else if (method === "equal_principal") {
      afterPrincipal =
        before.monthlyPrincipal > 0
          ? Math.round(before.monthlyPrincipal * (newP / P))
          : remainingMonths && remainingMonths > 0
            ? Math.round(newP / remainingMonths)
            : 0;
      afterTotal = afterPrincipal + afterInterest;
    } else {
      // equal_payment (or other): keep remaining term fixed
      if (Math.abs(newRate - currentRate) < 1e-6) {
        afterTotal = Math.round(before.monthlyTotal * (newP / P));
      } else if (remainingMonths && remainingMonths > 0) {
        const basePmt = calcEqualPayment(P, currentRate, remainingMonths);
        const nextPmt = calcEqualPayment(newP, newRate, remainingMonths);
        afterTotal =
          basePmt > 0 && before.monthlyTotal > 0
            ? Math.round(before.monthlyTotal * (nextPmt / basePmt))
            : Math.round(nextPmt);
      } else {
        // Without remaining term, adjust interest portion while scaling principal portion
        afterPrincipal = Math.round(before.monthlyPrincipal * (newP / P));
        afterTotal = afterPrincipal + afterInterest;
      }
      afterTotal = Math.max(afterInterest, afterTotal);
      afterPrincipal = Math.max(0, afterTotal - afterInterest);
    }
  }

  const monthlyDelta = afterTotal - before.monthlyTotal;
  const monthlyInterestDelta = afterInterest - before.monthlyInterest;
  const annualInterestSaved = Math.round(
    (before.monthlyInterest - afterInterest) * 12
  );

  let totalInterestSaved: number | null = null;
  let beforeLifetimeInterest: number | null = null;

  if (P > 0 && remainingMonths !== null && remainingMonths > 0) {
    if (method === "bullet") {
      beforeLifetimeInterest = Math.round(P * i0 * remainingMonths);
      const afterLife = isFullPayoff
        ? 0
        : Math.round(newP * i1 * remainingMonths);
      totalInterestSaved = Math.round(beforeLifetimeInterest - afterLife);
    } else if (method === "equal_principal") {
      beforeLifetimeInterest = Math.round(
        (P * i0 * (remainingMonths + 1)) / 2
      );
      const afterLife = isFullPayoff
        ? 0
        : Math.round((newP * i1 * (remainingMonths + 1)) / 2);
      totalInterestSaved = Math.round(beforeLifetimeInterest - afterLife);
    } else {
      beforeLifetimeInterest = Math.max(
        0,
        Math.round(before.monthlyTotal * remainingMonths - P)
      );
      const afterLife = isFullPayoff
        ? 0
        : Math.max(0, Math.round(afterTotal * remainingMonths - newP));
      totalInterestSaved = Math.round(beforeLifetimeInterest - afterLife);
    }
  }

  // Optional comparison for equal_payment: keep monthly payment unchanged -> shorten term
  let keepPaymentOption: DebtSimulationResult["keepPaymentOption"] = null;
  if (
    method === "equal_payment" &&
    !isFullPayoff &&
    prepay > 0 &&
    before.monthlyTotal > 0 &&
    remainingMonths !== null &&
    remainingMonths > 0 &&
    beforeLifetimeInterest !== null
  ) {
    const newMonths = calcMonthsToPayoff(newP, newRate, before.monthlyTotal);
    if (newMonths !== null && newMonths < remainingMonths) {
      const monthsShortened = remainingMonths - newMonths;
      const shortLifeInterest = Math.max(
        0,
        Math.round(before.monthlyTotal * newMonths - newP)
      );
      keepPaymentOption = {
        newMonths,
        monthsShortened,
        totalInterestSaved: Math.max(
          0,
          Math.round(beforeLifetimeInterest - shortLifeInterest)
        ),
      };
    }
  }

  return {
    debtId: debt.id || debt.lender || "debt",
    lender: debt.lender || "대출",
    method,
    currentPrincipal: P,
    prepayAmount: prepay,
    newPrincipal: newP,
    currentRate,
    newRate,
    remainingMonths,
    isFullPayoff,
    before,
    after: {
      monthlyTotal: afterTotal,
      monthlyPrincipal: afterPrincipal,
      monthlyInterest: afterInterest,
    },
    monthlyDelta,
    monthlyInterestDelta,
    annualInterestSaved,
    totalInterestSaved,
    keepPaymentOption,
  };
}

export function comparePrepaymentAcrossDebts(
  debts: DebtRow[],
  rawPrepayKrw: number,
  todayIso = todayKst()
): CrossDebtComparison {
  const active = debts.filter((d) => Number(d.principal || 0) > 0);
  if (active.length < 2 || rawPrepayKrw <= 0) {
    return { bestMonthlyDrop: null, bestAnnualInterest: null };
  }

  const sims = active.map((d) =>
    simulateDebtPrepayment(d, rawPrepayKrw, { todayIso })
  );

  const bestMonthlyDrop = [...sims].sort(
    (a, b) => a.monthlyDelta - b.monthlyDelta
  )[0];
  const bestAnnualInterest = [...sims].sort(
    (a, b) => b.annualInterestSaved - a.annualInterestSaved
  )[0];

  return { bestMonthlyDrop, bestAnnualInterest };
}

export function formatMonthsKo(months: number): string {
  const m = Math.max(0, Math.round(months));
  const y = Math.floor(m / 12);
  const rem = m % 12;
  if (y > 0 && rem > 0) return `${y}년 ${rem}개월`;
  if (y > 0) return `${y}년`;
  return `${rem}개월`;
}
