import {
  aggregateByTicker,
  depositBalance,
  type DepositRow,
  type LiveHolding,
  type NetWorth,
  type OtherAssetRow,
} from "@/lib/portfolio";

export type HealthTone = "good" | "caution" | "warn" | "neutral";

export type TopHoldingShare = {
  ticker: string;
  name: string;
  valueKrw: number;
  pctOfInvest: number;
  pctOfGross: number;
  returnPct: number | null;
};

export type ConcentrationHealth = {
  tone: HealthTone;
  badge: string;
  summary: string;
  holdingCount: number;
  investTotalKrw: number;
  top1PctOfInvest: number;
  top3PctOfInvest: number;
  topHoldings: TopHoldingShare[];
};

export type CurrencyHealth = {
  tone: HealthTone;
  badge: string;
  summary: string;
  krwTotalKrw: number;
  usdTotalKrw: number;
  usdInvestKrw: number;
  usdCashKrw: number;
  usdAmount: number;
  krwPct: number;
  usdPct: number;
  fxDelta100Krw: number | null;
  usdkrw: number | null;
};

export type LiquidityHealth = {
  tone: HealthTone;
  badge: string;
  summary: string;
  immediateCashKrw: number;
  marketableKrw: number;
  lockedKrw: number;
  liquidKrw: number;
  immediateCashPct: number;
  marketablePct: number;
  lockedPct: number;
  liquidPct: number;
};

export type PortfolioHealth = {
  grossKrw: number;
  concentration: ConcentrationHealth;
  currency: CurrencyHealth;
  liquidity: LiquidityHealth;
};

export type CashAccountLite = {
  currency: string;
  cash_balance: number;
};

export function computePortfolioHealth(input: {
  nw: NetWorth;
  live: LiveHolding[];
  cashAccounts: CashAccountLite[];
  deposits: DepositRow[];
  otherAssets: OtherAssetRow[];
  usdkrw: number | null;
}): PortfolioHealth {
  const { nw, live, cashAccounts, deposits, otherAssets, usdkrw } = input;
  const grossKrw = Math.max(0, Number(nw.gross || 0));

  // ---------------------------------------------------------------------------
  // 1. Concentration (쏠림 진단)
  // ---------------------------------------------------------------------------
  const aggregated = aggregateByTicker(live)
    .filter((r) => r.value_krw > 0)
    .sort((a, b) => b.value_krw - a.value_krw);
  const investTotalKrw = aggregated.reduce((s, r) => s + r.value_krw, 0);

  const topHoldings: TopHoldingShare[] = aggregated.slice(0, 3).map((r) => ({
    ticker: r.ticker,
    name: r.name || r.ticker,
    valueKrw: r.value_krw,
    pctOfInvest: investTotalKrw > 0 ? (r.value_krw / investTotalKrw) * 100 : 0,
    pctOfGross: grossKrw > 0 ? (r.value_krw / grossKrw) * 100 : 0,
    returnPct: r.return_pct,
  }));

  const top1PctOfInvest = topHoldings[0]?.pctOfInvest ?? 0;
  const top3PctOfInvest = topHoldings.reduce((s, h) => s + h.pctOfInvest, 0);

  let concTone: HealthTone = "neutral";
  let concBadge = "투자 없음";
  let concSummary = "보유 중인 투자 종목이 없습니다.";

  if (investTotalKrw > 0) {
    const topName = topHoldings[0]?.name || "최대 종목";
    if (
      top1PctOfInvest >= 35 ||
      (aggregated.length >= 4 && top3PctOfInvest >= 75)
    ) {
      concTone = "warn";
      concBadge = "쏠림 주의";
      concSummary = `${topName} 비중 ${top1PctOfInvest.toFixed(0)}% · 상위 ${topHoldings.length}개가 투자의 ${top3PctOfInvest.toFixed(0)}%`;
    } else if (
      top1PctOfInvest >= 22 ||
      (aggregated.length >= 4 && top3PctOfInvest >= 60)
    ) {
      concTone = "caution";
      concBadge = "다소 집중";
      concSummary = `${topName} 비중 ${top1PctOfInvest.toFixed(0)}% · 상위 ${topHoldings.length}개가 투자의 ${top3PctOfInvest.toFixed(0)}%`;
    } else {
      concTone = "good";
      concBadge = "분산 양호";
      concSummary = `총 ${aggregated.length}종목 분산 · 최대 종목 ${top1PctOfInvest.toFixed(0)}%`;
    }
  }

  // ---------------------------------------------------------------------------
  // 2. Currency & FX Sensitivity (원화 vs 달러 노출)
  // ---------------------------------------------------------------------------
  const usdInvestKrw = live
    .filter((h) => (h.ccy || "KRW").toUpperCase() === "USD" && (h.value_krw || 0) > 0)
    .reduce((s, h) => s + Number(h.value_krw || 0), 0);

  const usdCashRaw = cashAccounts
    .filter((a) => (a.currency || "KRW").toUpperCase() === "USD" && Number(a.cash_balance || 0) > 0)
    .reduce((s, a) => s + Number(a.cash_balance || 0), 0);
  const usdCashKrw = usdkrw && usdkrw > 0 ? usdCashRaw * usdkrw : 0;

  const usdTotalKrw = Math.min(grossKrw, usdInvestKrw + usdCashKrw);
  const krwTotalKrw = Math.max(0, grossKrw - usdTotalKrw);
  const usdPct = grossKrw > 0 ? (usdTotalKrw / grossKrw) * 100 : 0;
  const krwPct = grossKrw > 0 ? Math.max(0, 100 - usdPct) : 0;

  const usdAmount = usdkrw && usdkrw > 0 ? usdTotalKrw / usdkrw : 0;
  const fxDelta100Krw =
    usdkrw && usdkrw > 0 && usdAmount > 0 ? Math.round(usdAmount * 100) : null;

  let fxTone: HealthTone = "neutral";
  let fxBadge = "원화 100%";
  let fxSummary = "달러 자산이 없어 환율 변동 영향이 거의 없습니다.";

  if (grossKrw <= 0) {
    fxBadge = "자산 없음";
    fxSummary = "등록된 자산이 없습니다.";
  } else if (usdTotalKrw > 0) {
    if (usdPct >= 65) {
      fxTone = "caution";
      fxBadge = "달러 비중 높음";
    } else if (usdPct >= 20) {
      fxTone = "good";
      fxBadge = "통화 분산";
    } else {
      fxTone = "neutral";
      fxBadge = "원화 중심";
    }
    fxSummary = `총자산의 ${usdPct.toFixed(0)}%가 달러 자산입니다.`;
  }

  // ---------------------------------------------------------------------------
  // 3. Liquidity (즉시 현금 / 환금 가능 / 장기 묶임)
  // ---------------------------------------------------------------------------
  let immediateCashKrw = Math.max(0, Number(nw.cash || 0));
  let marketableKrw = Math.max(0, Number(nw.invest || 0));
  let lockedKrw = 0;

  for (const dep of deposits) {
    const val = Math.max(0, depositBalance(dep));
    if (val <= 0) continue;
    const kind = dep.deposit_kind || "time";
    if (kind === "demand" || kind === "cma") {
      immediateCashKrw += val;
    } else if (kind === "subscription") {
      lockedKrw += val;
    } else {
      marketableKrw += val;
    }
  }

  for (const o of otherAssets) {
    const val = Math.max(0, Number(o.value_krw || 0));
    if (val <= 0) continue;
    if (o.asset_kind === "deposit") continue;
    if (o.asset_kind === "crypto") {
      marketableKrw += val;
    } else {
      lockedKrw += val;
    }
  }

  const liqDenom = immediateCashKrw + marketableKrw + lockedKrw;
  const liquidKrw = immediateCashKrw + marketableKrw;
  const immediateCashPct = liqDenom > 0 ? (immediateCashKrw / liqDenom) * 100 : 0;
  const marketablePct = liqDenom > 0 ? (marketableKrw / liqDenom) * 100 : 0;
  const lockedPct = liqDenom > 0 ? (lockedKrw / liqDenom) * 100 : 0;
  const liquidPct = liqDenom > 0 ? (liquidKrw / liqDenom) * 100 : 0;

  let liqTone: HealthTone = "neutral";
  let liqBadge = "자산 없음";
  let liqSummary = "등록된 자산이 없습니다.";

  if (liqDenom > 0) {
    if (liquidPct < 20) {
      liqTone = "warn";
      liqBadge = "유동성 낮음";
      liqSummary = `부동산·연금 등 묶인 자산이 ${lockedPct.toFixed(0)}%로 비상 현금 확보가 중요해요.`;
    } else if (immediateCashPct < 5 && liquidPct < 50) {
      liqTone = "caution";
      liqBadge = "현금 여유 점검";
      liqSummary = `즉시 현금 ${immediateCashPct.toFixed(0)}% · 환금 가능 자산 포함 유동성 ${liquidPct.toFixed(0)}%.`;
    } else {
      liqTone = "good";
      liqBadge = "유동성 양호";
      liqSummary = `바로·단기 현금화 가능 ${liquidPct.toFixed(0)}% · 장기 묶임 ${lockedPct.toFixed(0)}%.`;
    }
  }

  return {
    grossKrw,
    concentration: {
      tone: concTone,
      badge: concBadge,
      summary: concSummary,
      holdingCount: aggregated.length,
      investTotalKrw,
      top1PctOfInvest,
      top3PctOfInvest,
      topHoldings,
    },
    currency: {
      tone: fxTone,
      badge: fxBadge,
      summary: fxSummary,
      krwTotalKrw,
      usdTotalKrw,
      usdInvestKrw,
      usdCashKrw,
      usdAmount,
      krwPct,
      usdPct,
      fxDelta100Krw,
      usdkrw,
    },
    liquidity: {
      tone: liqTone,
      badge: liqBadge,
      summary: liqSummary,
      immediateCashKrw,
      marketableKrw,
      lockedKrw,
      liquidKrw,
      immediateCashPct,
      marketablePct,
      lockedPct,
      liquidPct,
    },
  };
}
