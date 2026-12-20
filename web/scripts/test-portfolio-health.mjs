/**
 * Unit tests for PortfolioHealth (concentration, FX sensitivity, liquidity).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

function loadTsModule(relPath, cache = new Map()) {
  const root = path.resolve(process.cwd(), "src");
  const full = path.resolve(root, relPath);
  if (cache.has(full)) return cache.get(full);

  const src = readFileSync(full, "utf8");
  const transpiled = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;

  const mod = { exports: {} };
  cache.set(full, mod.exports);
  const customRequire = (spec) => {
    if (spec.startsWith("@/")) {
      return loadTsModule(spec.slice(2) + ".ts", cache);
    }
    throw new Error(`Unexpected import: ${spec}`);
  };
  const fn = new Function("exports", "require", "module", transpiled);
  fn(mod.exports, customRequire, mod);
  cache.set(full, mod.exports);
  return mod.exports;
}

const { computePortfolioHealth } = loadTsModule("lib/portfolio-health.ts");

// Scenario: 1억 invest (60M NVDA USD + 25M SCHD USD + 15M 삼성 KRW), 10M cash (5M KRW + $3571 USD),
// 20M deposits (10M time + 5M demand + 5M subscription), 70M other (70M real_estate) => gross 200M
const usdkrw = 1400;
const usdCash = 5_000_000 / usdkrw;
const live = [
  {
    ticker: "NVDA",
    name: "엔비디아",
    account_id: "a1",
    institution: "토스증권",
    qty: 100,
    avg: 300,
    price: 428.57,
    value: 42857,
    value_krw: 60_000_000,
    cost_krw: 40_000_000,
    return_pct: 50,
    ccy: "USD",
    region: "해외",
    ownership: "mine",
  },
  {
    ticker: "SCHD",
    name: "SCHD",
    account_id: "a1",
    institution: "토스증권",
    qty: 500,
    avg: 30,
    price: 35.71,
    value: 17857,
    value_krw: 25_000_000,
    cost_krw: 22_000_000,
    return_pct: 13.6,
    ccy: "USD",
    region: "해외",
    ownership: "mine",
  },
  {
    ticker: "005930",
    name: "삼성전자",
    account_id: "a2",
    institution: "한국투자증권",
    qty: 200,
    avg: 70000,
    price: 75000,
    value: 15_000_000,
    value_krw: 15_000_000,
    cost_krw: 14_000_000,
    return_pct: 7.1,
    ccy: "KRW",
    region: "국내",
    ownership: "spouse",
  },
];

const deposits = [
  { deposit_kind: "time", principal: 10_000_000, current_value: 10_000_000, interest_rate: 3.5, start_date: null, maturity_date: null, ownership: "mine", institution: "카카오", name: "예금" },
  { deposit_kind: "demand", principal: 5_000_000, current_value: 5_000_000, interest_rate: 1.0, start_date: null, maturity_date: null, ownership: "mine", institution: "토스", name: "파킹" },
  { deposit_kind: "subscription", principal: 5_000_000, current_value: 5_000_000, interest_rate: 2.0, start_date: null, maturity_date: null, ownership: "spouse", institution: "국민", name: "청약" },
];

const otherAssets = [
  { name: "아파트", asset_kind: "real_estate", value_krw: 70_000_000, ownership: "joint" },
];

const nw = {
  invest: 100_000_000,
  cash: 10_000_000,
  deposits: 20_000_000,
  other: 70_000_000,
  debt: 0,
  gross: 200_000_000,
  net: 200_000_000,
  domestic: 15_000_000,
  overseas: 85_000_000,
  cash_ratio: 0.05,
  other_rows: otherAssets,
  deposit_rows: deposits,
};

const h = computePortfolioHealth({
  nw,
  live,
  cashAccounts: [
    { currency: "KRW", cash_balance: 5_000_000 },
    { currency: "USD", cash_balance: usdCash },
  ],
  deposits,
  otherAssets,
  usdkrw,
});

// Concentration: NVDA is 60% of invest -> warn
assert.equal(h.concentration.tone, "warn");
assert.equal(h.concentration.badge, "쏠림 주의");
assert.equal(Math.round(h.concentration.top1PctOfInvest), 60);
assert.equal(Math.round(h.concentration.top3PctOfInvest), 100);
assert.equal(h.concentration.topHoldings[0].ticker, "NVDA");

// Currency: 85M invest USD + 5M cash USD = 90M USD / 200M gross = 45% -> good (통화 분산)
assert.equal(Math.round(h.currency.usdTotalKrw), 90_000_000);
assert.equal(Math.round(h.currency.usdPct), 45);
assert.equal(h.currency.tone, "good");
assert.equal(h.currency.badge, "통화 분산");
// FX delta for ±100 KRW: (90_000_000 / 1400) * 100 ≈ 6_428_571
assert.equal(h.currency.fxDelta100Krw, Math.round((90_000_000 / 1400) * 100));

// Liquidity: immediateCash = 10M cash + 5M demand = 15M; marketable = 100M invest + 10M time = 110M; locked = 5M sub + 70M re = 75M
assert.equal(h.liquidity.immediateCashKrw, 15_000_000);
assert.equal(h.liquidity.marketableKrw, 110_000_000);
assert.equal(h.liquidity.lockedKrw, 75_000_000);
assert.equal(h.liquidity.immediateCashKrw + h.liquidity.marketableKrw + h.liquidity.lockedKrw, 200_000_000);
assert.equal(h.liquidity.tone, "good");

// Empty check
const empty = computePortfolioHealth({
  nw: { ...nw, invest: 0, cash: 0, deposits: 0, other: 0, gross: 0, net: 0 },
  live: [],
  cashAccounts: [],
  deposits: [],
  otherAssets: [],
  usdkrw,
});
assert.equal(empty.concentration.badge, "투자 없음");
assert.equal(empty.currency.badge, "자산 없음");
assert.equal(empty.liquidity.badge, "자산 없음");

console.log("portfolio health unit tests ok", {
  top1Pct: h.concentration.top1PctOfInvest,
  usdPct: h.currency.usdPct,
  fxDelta100Krw: h.currency.fxDelta100Krw,
  liquidPct: h.liquidity.liquidPct,
});
