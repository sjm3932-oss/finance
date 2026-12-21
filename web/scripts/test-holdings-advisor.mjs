/**
 * Unit tests for holdings exposure classification, hidden overlap detection,
 * ETF vs individual stock distinction, and tax placement hints.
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

const { analyzeHoldingsAdvice, buildAiHoldingsReviewPrompt } = loadTsModule(
  "lib/holdings-advisor.ts"
);

const accounts = [
  { id: "acc-gen", institution: "토스증권", account_type: "brokerage", currency: "USD", ownership: "mine", memo: "일반" },
  { id: "acc-pen", institution: "한국투자증권", account_type: "brokerage", currency: "KRW", ownership: "mine", memo: "연금저축" },
];

// Scenario 1: Hidden S&P500 overlap across TIGER + VOO + QQQM + NVDA (big-tech overlap!)
const live = [
  {
    ticker: "360750",
    name: "TIGER 미국S&P500",
    account_id: "acc-pen",
    institution: "한국투자증권",
    qty: 1000,
    avg: 18000,
    price: 20000,
    value: 20_000_000,
    value_krw: 20_000_000,
    cost_krw: 18_000_000,
    return_pct: 11.1,
    ccy: "KRW",
    region: "국내",
    ownership: "mine",
  },
  {
    ticker: "VOO",
    name: "Vanguard S&P 500 ETF",
    account_id: "acc-gen",
    institution: "토스증권",
    qty: 20,
    avg: 500,
    price: 535,
    value: 10700,
    value_krw: 15_000_000,
    cost_krw: 14_000_000,
    return_pct: 7.1,
    ccy: "USD",
    region: "해외",
    ownership: "mine",
  },
  {
    ticker: "QQQM",
    name: "Invesco NASDAQ 100",
    account_id: "acc-gen",
    institution: "토스증권",
    qty: 30,
    avg: 200,
    price: 238,
    value: 7142,
    value_krw: 10_000_000,
    cost_krw: 8_400_000,
    return_pct: 19,
    ccy: "USD",
    region: "해외",
    ownership: "mine",
  },
  {
    ticker: "NVDA",
    name: "엔비디아",
    account_id: "acc-gen",
    institution: "토스증권",
    qty: 50,
    avg: 100,
    price: 142,
    value: 7142,
    value_krw: 15_000_000,
    cost_krw: 10_000_000,
    return_pct: 50,
    ccy: "USD",
    region: "해외",
    ownership: "mine",
  },
];

const report = analyzeHoldingsAdvice(live, accounts);

// S&P500 combined = 35M / 60M = 58.3% across 2 distinct tickers -> hidden overlap detected!
assert.equal(report.overlaps.length, 1);
assert.equal(report.overlaps[0].groupKey, "sp500");
assert.equal(report.overlaps[0].tickers.length, 2);
assert.equal(Math.round(report.overlaps[0].combinedPct), 58);

// Big-tech overlap insight triggered (S&P500 58% + Nasdaq 17% + NVDA 25% = 100%)
assert.ok(report.insights.some((i) => i.id === "us-tech-overlap"));
// Individual stock NVDA 25% triggers caution/warn single stock insight
assert.ok(report.insights.some((i) => i.id === "single-warn-NVDA"));
// ETF 75% / Single 25%
assert.equal(Math.round(report.etfPct), 75);
assert.equal(Math.round(report.singleStockPct), 25);
// US exposure should include KR-listed TIGER 미국S&P500 -> 100%
assert.equal(Math.round(report.usExposurePct), 100);

// Scenario 2: Pure S&P500 ETF only (no single stocks -> should NOT trigger single-stock alarm, should give calm S&P500 core + ETF-only)
const pureEtf = analyzeHoldingsAdvice([live[0], live[1]], accounts);
assert.ok(pureEtf.insights.some((i) => i.id === "sp500-core"));
assert.ok(pureEtf.insights.some((i) => i.id === "etf-only"));
assert.equal(pureEtf.topSingleStock, null);

// Scenario 3: Dividend ETF mostly in taxable account when pension account exists
const divHeavy = [
  {
    ...live[1],
    ticker: "SCHD",
    name: "Schwab US Dividend",
    account_id: "acc-gen",
    value_krw: 10_000_000,
  },
];
const divRep = analyzeHoldingsAdvice(divHeavy, accounts);
assert.ok(divRep.insights.some((i) => i.id === "tax-placement"));

// Prompt builder check
const prompt = buildAiHoldingsReviewPrompt(report, "전체");
assert.ok(prompt.includes("S&P 500 지수"));
assert.ok(prompt.includes("ETF 75%"));

console.log("holdings advisor unit tests ok", {
  sp500OverlapPct: Math.round(report.overlaps[0].combinedPct),
  insights: report.insights.map((i) => i.tag),
});
