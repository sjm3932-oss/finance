/**
 * Unit tests for asset calendar math:
 * - day clamping (31st in Feb/Apr)
 * - deposit payment_day override vs start_date fallback
 * - debt payment completion dedupe & overdue detection
 * - expected dividend cadence (monthly / quarterly / annual) & confirmed dedupe
 * - upcoming D-Day sorting & cashflow summary
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

// Load calendar helpers via lightweight TS transpile in-memory so we test the real module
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
      const target = spec.slice(2) + ".ts";
      return loadTsModule(target, cache);
    }
    throw new Error(`Unexpected import: ${spec}`);
  };
  const fn = new Function("exports", "require", "module", transpiled);
  fn(mod.exports, customRequire, mod);
  cache.set(full, mod.exports);
  return mod.exports;
}

const cal = loadTsModule("lib/calendar.ts");

// 1. Month clamping (leap vs non-leap, 30-day months)
assert.equal(cal.clampDayOfMonth(2026, 2, 31), "2026-02-28");
assert.equal(cal.clampDayOfMonth(2028, 2, 31), "2028-02-29");
assert.equal(cal.clampDayOfMonth(2026, 4, 31), "2026-04-30");
assert.equal(cal.clampDayOfMonth(2026, 12, 5), "2026-12-05");

// 2. Grid shape
const grid = cal.buildMonthGrid(2026, 12);
assert.equal(grid.length % 7, 0);
assert.equal(grid.filter((c) => c.inMonth).length, 31);
assert.equal(grid[0].dow, 0);

// 3. Full scenario fixture
const fixture = {
  todayIso: "2026-12-20",
  usdkrw: 1400,
  accounts: [
    { id: "acc-mine", institution: "토스증권", account_type: "brokerage", currency: "USD", ownership: "mine" },
    { id: "acc-spouse", institution: "한국투자증권", account_type: "brokerage", currency: "KRW", ownership: "spouse" },
  ],
  liveAll: [
    {
      ticker: "JEPI",
      name: "JEPI",
      account_id: "acc-mine",
      institution: "토스증권",
      qty: 100,
      avg: 55,
      price: 58,
      value: 5800,
      value_krw: 8120000,
      cost_krw: 7700000,
      return_pct: 5.4,
      ccy: "USD",
      region: "해외",
      ownership: "mine",
    },
    {
      ticker: "SCHD",
      name: "SCHD",
      account_id: "acc-mine",
      institution: "토스증권",
      qty: 50,
      avg: 28,
      price: 30,
      value: 1500,
      value_krw: 2100000,
      cost_krw: 1960000,
      return_pct: 7.1,
      ccy: "USD",
      region: "해외",
      ownership: "mine",
    },
  ],
  debts: [
    {
      id: "debt-1",
      lender: "KB국민 주택담보대출",
      principal: 200_000_000,
      interest_rate: 4.2,
      debt_kind: "mortgage",
      repayment_method: "equal_payment",
      payment_day: 25,
      monthly_payment: 1_200_000,
      start_date: "2025-01-25",
      due_date: "2045-01-25",
      ownership: "mine",
    },
    {
      id: "debt-2",
      lender: "한국장학재단 학자금대출 1학기",
      principal: 5_000_000,
      interest_rate: 1.7,
      debt_kind: "student",
      repayment_method: "equal_payment",
      payment_day: 10,
      monthly_payment: 200_000,
      start_date: "2024-03-10",
      due_date: "2028-03-10",
      ownership: "spouse",
    },
    {
      id: "debt-3",
      lender: "신한 신용대출",
      principal: 10_000_000,
      interest_rate: 5.0,
      debt_kind: "credit",
      repayment_method: "bullet",
      payment_day: 15,
      monthly_payment: 0,
      start_date: "2026-01-15",
      due_date: "2027-01-15",
      ownership: "mine",
    },
  ],
  debtTxs: [
    {
      id: "tx-1",
      debt_id: "debt-2",
      tx_date: "2026-12-10",
      tx_type: "payment",
      amount: 200_000,
      principal_portion: 193_000,
      interest_portion: 7_000,
      memo: "대출분할상환",
    },
  ],
  deposits: [
    {
      id: "dep-1",
      institution: "신한은행",
      name: "청년 적금",
      deposit_kind: "installment",
      principal: 0,
      current_value: 0,
      monthly_amount: 500_000,
      interest_rate: 4.0,
      start_date: "2026-01-05",
      maturity_date: "2027-01-05",
      payment_day: 25, // 별도 납입일 (가입일 5일이 아닌 25일!)
      ownership: "spouse",
    },
    {
      id: "dep-2",
      institution: "카카오뱅크",
      name: "비상금 정기예금",
      deposit_kind: "time",
      principal: 10_000_000,
      current_value: 10_000_000,
      monthly_amount: 0,
      interest_rate: 3.5,
      start_date: "2025-12-28",
      maturity_date: "2026-12-28",
      ownership: "mine",
    },
  ],
  dividends: [
    // JEPI: monthly dividend (Sep, Oct, Nov -> Dec should be estimated!)
    { id: "d1", pay_date: "2026-09-05", ticker: "JEPI", name: "JEPI", amount: 40, currency: "USD", account_id: "acc-mine", memo: null },
    { id: "d2", pay_date: "2026-10-06", ticker: "JEPI", name: "JEPI", amount: 42, currency: "USD", account_id: "acc-mine", memo: null },
    { id: "d3", pay_date: "2026-11-05", ticker: "JEPI", name: "JEPI", amount: 44, currency: "USD", account_id: "acc-mine", memo: null },
    // SCHD: quarterly dividend (Jun, Sep -> Dec confirmed, so NO duplicate estimate in Dec; Mar 2027 estimated!)
    { id: "d4", pay_date: "2026-06-28", ticker: "SCHD", name: "SCHD", amount: 30, currency: "USD", account_id: "acc-mine", memo: null },
    { id: "d5", pay_date: "2026-09-29", ticker: "SCHD", name: "SCHD", amount: 32, currency: "USD", account_id: "acc-mine", memo: null },
    { id: "d6", pay_date: "2026-12-18", ticker: "SCHD", name: "SCHD", amount: 35, currency: "USD", account_id: "acc-mine", memo: null },
  ],
};

// Test Dec 2026
const decEvents = cal.buildMonthCalendarEvents(fixture, 2026, 12);

// Deposit separate payment_day=25 used instead of start_date day=5
const depPay = decEvents.find((e) => e.category === "deposit_payment");
assert.ok(depPay, "deposit payment should exist");
assert.equal(depPay.date, "2026-12-25");
assert.equal(depPay.amountKrw, 500_000);
assert.equal(depPay.status, "scheduled");

// Debt 1 scheduled on Dec 25, Debt 2 completed on Dec 10 (no duplicate), Debt 3 overdue on Dec 15
const debtEvs = decEvents.filter((e) => e.category === "debt_payment");
assert.equal(debtEvs.length, 3);
assert.equal(debtEvs.find((e) => e.meta.debtId === "debt-2").status, "completed");
assert.equal(debtEvs.find((e) => e.meta.debtId === "debt-3").status, "overdue");
assert.equal(debtEvs.find((e) => e.meta.debtId === "debt-1").status, "scheduled");

// Dividends in Dec 2026: SCHD confirmed (no duplicate estimate), JEPI estimated (monthly)
const divEvs = decEvents.filter((e) => e.category === "dividend");
assert.equal(divEvs.length, 2);
const schdDec = divEvs.find((e) => e.meta.ticker === "SCHD");
const jepiDec = divEvs.find((e) => e.meta.ticker === "JEPI");
assert.equal(schdDec.status, "completed");
assert.equal(jepiDec.status, "estimated");
assert.equal(jepiDec.meta.cadenceLabel, "월배당 추정");
assert.equal(jepiDec.amountKrw, Math.round(42 * 1400));

// Deposit maturity on Dec 28
const matDec = decEvents.find((e) => e.category === "maturity");
assert.ok(matDec);
assert.equal(matDec.date, "2026-12-28");
assert.equal(matDec.direction, "inflow");
assert.ok(matDec.amountKrw > 10_000_000);

// Test Jan 2027: dep-1 matures on 2027-01-05 (so NO monthly deposit payment on maturity month, only maturity!)
const jan27 = cal.buildMonthCalendarEvents(fixture, 2027, 1);
assert.equal(jan27.filter((e) => e.category === "deposit_payment").length, 0);
assert.ok(jan27.some((e) => e.category === "maturity" && e.date === "2027-01-05"));
assert.ok(jan27.some((e) => e.category === "maturity" && e.meta.isDebtMaturity && e.date === "2027-01-15"));

// Test Mar 2027: SCHD quarterly dividend projected
const mar27 = cal.buildMonthCalendarEvents(fixture, 2027, 3);
const schdMar = mar27.find((e) => e.category === "dividend" && e.meta.ticker === "SCHD");
assert.ok(schdMar, "SCHD quarterly dividend should project in Mar 2027");
assert.equal(schdMar.status, "estimated");
assert.equal(schdMar.meta.cadenceLabel, "분기배당 추정");

// Owner filter test: spouse only
const decSpouse = cal.buildMonthCalendarEvents(fixture, 2026, 12, { ownership: "spouse" });
assert.ok(decSpouse.every((e) => e.ownership === "spouse"));
assert.equal(decSpouse.length, 2); // debt-2 completed + dep-1 payment

// Upcoming events test
const upcoming = cal.getUpcomingCalendarEvents(fixture, { daysAhead: 45 });
assert.equal(upcoming[0].status, "overdue"); // debt-3 overdue comes first
assert.ok(upcoming.some((e) => e.date === "2026-12-25"));
assert.ok(upcoming.some((e) => e.date === "2026-12-28"));

// Cashflow summary test
const sum = cal.summarizeMonthCashflow(decEvents);
assert.equal(sum.transferKrw, 500_000);
assert.equal(sum.overdueCount, 1);
assert.equal(sum.maturityCount, 1);
assert.ok(sum.estimatedInflowKrw > 0);
assert.ok(sum.remainingOutflowKrw >= 1_200_000);

// Custom recurring schedules test (yearly 재산세 7/31, monthly 관리비 31st -> clamped in Feb, once 금리 점검)
const withSchedules = {
  ...fixture,
  schedules: [
    {
      id: "sc-tax-1",
      title: "재산세 1기분 (주택)",
      schedule_kind: "tax",
      direction: "outflow",
      amount_krw: 450_000,
      recurrence: "yearly",
      event_date: "2026-07-31",
      ownership: "joint",
      memo: "위택스",
    },
    {
      id: "sc-mon-1",
      title: "아파트 관리비",
      schedule_kind: "real_estate",
      direction: "outflow",
      amount_krw: 300_000,
      recurrence: "monthly",
      event_date: "2026-12-31",
      ownership: "mine",
      memo: null,
    },
    {
      id: "sc-once-1",
      title: "주담대 금리 갱신 확인",
      schedule_kind: "real_estate",
      direction: "info",
      amount_krw: 0,
      recurrence: "once",
      event_date: "2027-02-15",
      ownership: "joint",
      memo: null,
    },
  ],
};

const jul27 = cal.buildMonthCalendarEvents(withSchedules, 2027, 7);
const taxJul = jul27.find((e) => e.category === "custom" && e.meta.scheduleId === "sc-tax-1");
assert.ok(taxJul, "yearly tax should repeat in July 2027");
assert.equal(taxJul.date, "2027-07-31");
assert.equal(taxJul.amountKrw, 450_000);

const feb27 = cal.buildMonthCalendarEvents(withSchedules, 2027, 2);
const monFeb = feb27.find((e) => e.category === "custom" && e.meta.scheduleId === "sc-mon-1");
assert.ok(monFeb, "monthly schedule on 31st should clamp to Feb 28");
assert.equal(monFeb.date, "2027-02-28");
const onceFeb = feb27.find((e) => e.category === "custom" && e.meta.scheduleId === "sc-once-1");
assert.ok(onceFeb && onceFeb.direction === "info" && onceFeb.amountKrw === 0);

console.log("calendar unit tests ok", {
  decCount: decEvents.length,
  upcomingCount: upcoming.length,
  inflowKrw: sum.inflowKrw,
  outflowKrw: sum.outflowKrw,
  transferKrw: sum.transferKrw,
});
