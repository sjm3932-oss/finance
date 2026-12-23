// Exact financial What-if simulators for wealth-chat tool calls.
// Mirrors web/src/lib/debt-simulator.ts & web/src/lib/portfolio-health.ts math
// so the AI reports exact formula results instead of mental arithmetic.

export type SimDebt = {
  id: string;
  lender: string;
  principal: number;
  interest_rate: number;
  repayment_method?: string | null;
  monthly_payment?: number | null;
  due_date?: string | null;
};

export type SimHolding = {
  ticker: string;
  name?: string | null;
  currency: string;
  market_value_krw: number;
  return_pct?: number | null;
  account_type?: string | null;
};

function parseIso(iso: string): [number, number, number] | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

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

function estimateRemainingMonths(debt: SimDebt, todayIso: string): number | null {
  const bal = Math.max(0, Number(debt.principal || 0));
  if (bal <= 0) return 0;
  if (debt.due_date) {
    const due = parseIso(String(debt.due_date).slice(0, 10));
    const cur = parseIso(todayIso);
    if (due && cur) {
      let months = (due[0] - cur[0]) * 12 + (due[1] - cur[1]);
      if (due[2] > cur[2]) months += 1;
      if (months >= 1) return months;
    }
  }
  const configured = Math.max(0, Number(debt.monthly_payment || 0));
  const method = debt.repayment_method || "equal_payment";
  if (configured > 0) {
    if (method === "equal_principal") return Math.max(1, Math.ceil(bal / configured));
    if (method === "equal_payment") return calcMonthsToPayoff(bal, Number(debt.interest_rate || 0), configured);
  }
  return null;
}

function estimateBaselineMonthly(debt: SimDebt, remainingMonths: number | null) {
  const bal = Math.max(0, Number(debt.principal || 0));
  const rate = Math.max(0, Number(debt.interest_rate || 0));
  const mi = Math.round((bal * rate) / 100 / 12);
  const configured = Math.max(0, Number(debt.monthly_payment || 0));
  const method = debt.repayment_method || "equal_payment";

  if (bal <= 0) return { monthlyInterest: 0, monthlyPrincipal: 0, monthlyTotal: 0 };
  if (method === "bullet") return { monthlyInterest: mi, monthlyPrincipal: 0, monthlyTotal: mi };

  if (configured > 0) {
    if (method === "equal_principal") {
      const mp = Math.min(bal, Math.round(configured));
      return { monthlyInterest: mi, monthlyPrincipal: mp, monthlyTotal: mp + mi };
    }
    const mt = Math.min(bal + mi, Math.round(configured));
    const mp = Math.max(0, Math.min(bal, mt - mi));
    return { monthlyInterest: Math.min(mi, mt), monthlyPrincipal: mp, monthlyTotal: mt };
  }

  if (remainingMonths && remainingMonths > 0) {
    if (method === "equal_principal") {
      const mp = Math.round(bal / remainingMonths);
      return { monthlyInterest: mi, monthlyPrincipal: mp, monthlyTotal: mp + mi };
    }
    const mt = Math.round(calcEqualPayment(bal, rate, remainingMonths));
    return {
      monthlyInterest: Math.min(mi, mt),
      monthlyPrincipal: Math.max(0, mt - mi),
      monthlyTotal: mt,
    };
  }
  return { monthlyInterest: mi, monthlyPrincipal: 0, monthlyTotal: mi };
}

export function simulateDebtPrepayment(
  debt: SimDebt,
  rawPrepayKrw: number,
  opts: { rateDeltaPct?: number; todayIso: string }
) {
  const P = Math.max(0, Number(debt.principal || 0));
  const prepay = Math.max(0, Math.min(P, Math.round(Number(rawPrepayKrw) || 0)));
  const newP = Math.max(0, P - prepay);
  const currentRate = Math.max(0, Number(debt.interest_rate || 0));
  const rateDelta = Number(opts.rateDeltaPct || 0);
  const newRate = Math.max(0, Number((currentRate + rateDelta).toFixed(4)));
  const method = debt.repayment_method || "equal_payment";
  const remainingMonths = estimateRemainingMonths(debt, opts.todayIso);
  const before = estimateBaselineMonthly(debt, remainingMonths);

  const isFullPayoff = P > 0 && newP <= 0;
  const i0 = currentRate / 100 / 12;
  const i1 = newRate / 100 / 12;

  let afterTotal = 0;
  let afterPrincipal = 0;
  let afterInterest = 0;

  if (P > 0 && newP > 0) {
    afterInterest = Math.round(newP * i1);
    if (method === "bullet") {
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
        afterPrincipal = Math.round(before.monthlyPrincipal * (newP / P));
        afterTotal = afterPrincipal + afterInterest;
      }
      afterTotal = Math.max(afterInterest, afterTotal);
      afterPrincipal = Math.max(0, afterTotal - afterInterest);
    }
  }

  const monthlyDelta = afterTotal - before.monthlyTotal;
  const monthlyInterestDelta = afterInterest - before.monthlyInterest;
  const annualInterestSaved = Math.round((before.monthlyInterest - afterInterest) * 12);

  let totalInterestSaved: number | null = null;
  let beforeLifetimeInterest: number | null = null;
  if (P > 0 && remainingMonths && remainingMonths > 0) {
    if (method === "bullet") {
      beforeLifetimeInterest = Math.round(P * i0 * remainingMonths);
      const afterLife = isFullPayoff ? 0 : Math.round(newP * i1 * remainingMonths);
      totalInterestSaved = Math.round(beforeLifetimeInterest - afterLife);
    } else if (method === "equal_principal") {
      beforeLifetimeInterest = Math.round((P * i0 * (remainingMonths + 1)) / 2);
      const afterLife = isFullPayoff ? 0 : Math.round((newP * i1 * (remainingMonths + 1)) / 2);
      totalInterestSaved = Math.round(beforeLifetimeInterest - afterLife);
    } else {
      beforeLifetimeInterest = Math.max(0, Math.round(before.monthlyTotal * remainingMonths - P));
      const afterLife = isFullPayoff ? 0 : Math.max(0, Math.round(afterTotal * remainingMonths - newP));
      totalInterestSaved = Math.round(beforeLifetimeInterest - afterLife);
    }
  }

  let keepPaymentOption: {
    new_months: number;
    months_shortened: number;
    total_interest_saved_krw: number;
  } | null = null;

  if (
    method === "equal_payment" &&
    !isFullPayoff &&
    prepay > 0 &&
    before.monthlyTotal > 0 &&
    remainingMonths &&
    remainingMonths > 0 &&
    beforeLifetimeInterest !== null
  ) {
    const newMonths = calcMonthsToPayoff(newP, newRate, before.monthlyTotal);
    if (newMonths !== null && newMonths < remainingMonths) {
      const shortLifeInterest = Math.max(0, Math.round(before.monthlyTotal * newMonths - newP));
      keepPaymentOption = {
        new_months: newMonths,
        months_shortened: remainingMonths - newMonths,
        total_interest_saved_krw: Math.max(0, Math.round(beforeLifetimeInterest - shortLifeInterest)),
      };
    }
  }

  return {
    debt_id: debt.id,
    lender: debt.lender,
    method,
    current_principal_krw: P,
    prepay_amount_krw: prepay,
    new_principal_krw: newP,
    current_rate_pct: currentRate,
    new_rate_pct: newRate,
    remaining_months: remainingMonths,
    is_full_payoff: isFullPayoff,
    before_monthly_total_krw: before.monthlyTotal,
    before_monthly_interest_krw: before.monthlyInterest,
    after_monthly_total_krw: afterTotal,
    after_monthly_interest_krw: afterInterest,
    monthly_total_delta_krw: monthlyDelta,
    monthly_interest_delta_krw: monthlyInterestDelta,
    annual_interest_saved_krw: annualInterestSaved,
    total_interest_saved_krw: totalInterestSaved,
    keep_payment_option: keepPaymentOption,
  };
}

export function simulateFxImpact(opts: {
  holdings: SimHolding[];
  usdCashRaw: number;
  currentUsdkrw: number | null;
  targetUsdkrw?: number | null;
  deltaUsdkrw?: number | null;
  grossAssetsKrw: number;
  netWorthKrw: number;
}) {
  const cur = opts.currentUsdkrw;
  if (!cur || cur <= 0) {
    return { ok: false, error: "현재 원/달러 환율 데이터가 없습니다." };
  }
  const usdInvestKrw = opts.holdings
    .filter((h) => h.currency.toUpperCase() === "USD" && h.market_value_krw > 0)
    .reduce((s, h) => s + h.market_value_krw, 0);
  const usdCashKrw = Math.max(0, opts.usdCashRaw) * cur;
  const totalUsdKrw = usdInvestKrw + usdCashKrw;
  const totalUsdAmount = totalUsdKrw / cur;

  let target = opts.targetUsdkrw ?? null;
  let delta = opts.deltaUsdkrw ?? null;
  if (target != null && target > 0) {
    delta = target - cur;
  } else if (delta != null) {
    target = cur + delta;
  } else {
    delta = 100;
    target = cur + 100;
  }

  const impactKrw = Math.round(totalUsdAmount * delta);
  const projectedNetWorthKrw = Math.round(opts.netWorthKrw + impactKrw);
  const per100Krw = Math.round(totalUsdAmount * 100);

  return {
    ok: true,
    current_usdkrw: Math.round(cur * 100) / 100,
    target_usdkrw: Math.round(target * 100) / 100,
    delta_usdkrw: Math.round(delta * 100) / 100,
    usd_exposure_usd: Math.round(totalUsdAmount * 100) / 100,
    usd_exposure_krw: Math.round(totalUsdKrw),
    usd_share_of_gross_pct:
      opts.grossAssetsKrw > 0
        ? Math.round((totalUsdKrw / opts.grossAssetsKrw) * 1000) / 10
        : 0,
    impact_krw: impactKrw,
    per_100krw_impact_krw: per100Krw,
    projected_net_worth_krw: projectedNetWorthKrw,
  };
}

export function simulateInvestVsRepay(opts: {
  amountKrw: number;
  loanRatePct: number;
  expectedReturnPct: number;
  years: number;
  taxRatePct?: number;
  lenderName?: string;
}) {
  const amt = Math.max(0, Math.round(opts.amountKrw));
  const years = Math.max(1, Math.min(30, Math.round(opts.years || 5)));
  const loanRate = Math.max(0, Number(opts.loanRatePct || 0));
  const investRate = Number(opts.expectedReturnPct || 0);
  const taxRate = Math.max(0, Math.min(50, Number(opts.taxRatePct ?? 15.4)));

  // Effective after-tax investment return vs guaranteed interest saved (tax-free equivalent)
  const effectiveInvestRate = investRate * (1 - taxRate / 100);
  const repaySimpleAnnual = Math.round(amt * (loanRate / 100));
  const repayCompoundTotal = Math.round(amt * (Math.pow(1 + loanRate / 100, years) - 1));
  const investGrossGain = Math.round(amt * (Math.pow(1 + investRate / 100, years) - 1));
  const investAfterTaxGain = Math.round(investGrossGain * (1 - taxRate / 100));
  const breakEvenGrossReturnPct =
    taxRate < 100 ? Math.round((loanRate / (1 - taxRate / 100)) * 100) / 100 : loanRate;

  return {
    ok: true,
    amount_krw: amt,
    years,
    lender: opts.lenderName || "대출",
    loan_rate_pct: loanRate,
    expected_gross_return_pct: investRate,
    assumed_tax_rate_pct: taxRate,
    effective_after_tax_return_pct: Math.round(effectiveInvestRate * 100) / 100,
    break_even_gross_return_pct: breakEvenGrossReturnPct,
    repay_annual_interest_saved_krw: repaySimpleAnnual,
    repay_compound_saved_krw: repayCompoundTotal,
    invest_gross_gain_krw: investGrossGain,
    invest_after_tax_gain_krw: investAfterTaxGain,
    difference_invest_minus_repay_krw: investAfterTaxGain - repayCompoundTotal,
    note: "투자 수익은 변동성이 있고 대출 이자 절감은 확정 수익(비과세 효과)입니다. 참고용 추정치입니다.",
  };
}

export function computePortfolioHealthSummary(opts: {
  holdings: SimHolding[];
  cashKrw: number;
  usdCashRaw: number;
  usdkrw: number | null;
  deposits: Array<{ deposit_kind?: unknown; balance: number }>;
  otherAssets: Array<{ asset_kind?: unknown; value_krw: number }>;
  grossKrw: number;
}) {
  const byTicker = new Map<string, { ticker: string; name: string; value: number }>();
  for (const h of opts.holdings) {
    if (h.account_type === "bank" || h.account_type === "loan") continue;
    const v = Math.max(0, Number(h.market_value_krw || 0));
    if (v <= 0) continue;
    const prev = byTicker.get(h.ticker);
    if (prev) {
      prev.value += v;
    } else {
      byTicker.set(h.ticker, {
        ticker: h.ticker,
        name: String(h.name || h.ticker),
        value: v,
      });
    }
  }
  const sorted = [...byTicker.values()].sort((a, b) => b.value - a.value);
  const investTotal = sorted.reduce((s, x) => s + x.value, 0);
  const top3 = sorted.slice(0, 3).map((x) => ({
    ticker: x.ticker,
    name: x.name,
    value_krw: Math.round(x.value),
    pct_of_invest: investTotal > 0 ? Math.round((x.value / investTotal) * 1000) / 10 : 0,
  }));
  const top1Pct = top3[0]?.pct_of_invest ?? 0;
  const top3Pct = Math.round(top3.reduce((s, x) => s + x.pct_of_invest, 0) * 10) / 10;

  // Currency
  const usdInvestKrw = opts.holdings
    .filter((h) => h.currency.toUpperCase() === "USD" && h.market_value_krw > 0)
    .reduce((s, h) => s + h.market_value_krw, 0);
  const usdCashKrw =
    opts.usdkrw && opts.usdkrw > 0 ? Math.max(0, opts.usdCashRaw) * opts.usdkrw : 0;
  const usdTotalKrw = Math.min(opts.grossKrw, usdInvestKrw + usdCashKrw);
  const usdPct = opts.grossKrw > 0 ? Math.round((usdTotalKrw / opts.grossKrw) * 1000) / 10 : 0;
  const fxDelta100Krw =
    opts.usdkrw && opts.usdkrw > 0 && usdTotalKrw > 0
      ? Math.round((usdTotalKrw / opts.usdkrw) * 100)
      : null;

  // Liquidity
  let immediateCash = Math.max(0, opts.cashKrw);
  let marketable = investTotal;
  let locked = 0;
  for (const d of opts.deposits) {
    const val = Math.max(0, d.balance);
    const kind = String(d.deposit_kind || "time");
    if (kind === "demand" || kind === "cma") immediateCash += val;
    else if (kind === "subscription") locked += val;
    else marketable += val;
  }
  for (const o of opts.otherAssets) {
    const val = Math.max(0, o.value_krw);
    const kind = String(o.asset_kind || "other");
    if (kind === "deposit") continue;
    if (kind === "crypto") marketable += val;
    else locked += val;
  }
  const denom = immediateCash + marketable + locked;
  const liquidPct = denom > 0 ? Math.round(((immediateCash + marketable) / denom) * 1000) / 10 : 0;
  const immediatePct = denom > 0 ? Math.round((immediateCash / denom) * 1000) / 10 : 0;
  const lockedPct = denom > 0 ? Math.round((locked / denom) * 1000) / 10 : 0;

  return {
    concentration: {
      holding_count: sorted.length,
      top1_pct: top1Pct,
      top3_pct: top3Pct,
      top3,
      status:
        top1Pct >= 35 || (sorted.length >= 4 && top3Pct >= 75)
          ? "쏠림 주의"
          : top1Pct >= 22 || (sorted.length >= 4 && top3Pct >= 60)
            ? "다소 집중"
            : "분산 양호",
    },
    currency: {
      usd_pct: usdPct,
      krw_pct: Math.round(Math.max(0, 100 - usdPct) * 10) / 10,
      usd_total_krw: Math.round(usdTotalKrw),
      fx_delta_100krw: fxDelta100Krw,
    },
    liquidity: {
      immediate_cash_krw: Math.round(immediateCash),
      immediate_cash_pct: immediatePct,
      marketable_krw: Math.round(marketable),
      locked_krw: Math.round(locked),
      locked_pct: lockedPct,
      liquid_pct: liquidPct,
    },
  };
}
