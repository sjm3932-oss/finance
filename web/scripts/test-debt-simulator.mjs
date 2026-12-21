/**
 * Unit tests for debt prepayment & interest-rate simulator.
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

const sim = loadTsModule("lib/debt-simulator.ts");

const mortgage = {
  id: "d-mort",
  lender: "KB국민 주택담보대출",
  principal: 200_000_000,
  interest_rate: 4.2,
  repayment_method: "equal_payment",
  monthly_payment: 1_200_000,
  due_date: "2046-12-21",
};

const credit = {
  id: "d-cred",
  lender: "신한 신용대출",
  principal: 20_000_000,
  interest_rate: 6.0,
  repayment_method: "bullet",
  monthly_payment: 0,
  due_date: "2028-12-21",
};

const student = {
  id: "d-stu",
  lender: "학자금대출",
  principal: 6_000_000,
  interest_rate: 1.7,
  repayment_method: "equal_principal",
  monthly_payment: 200_000,
  due_date: "2029-06-21",
};

// 1. Prepay 0 -> exact continuity (no rounding drift)
const zero = sim.simulateDebtPrepayment(mortgage, 0, { todayIso: "2026-12-21" });
assert.equal(zero.monthlyDelta, 0);
assert.equal(zero.before.monthlyTotal, 1_200_000);
assert.equal(zero.after.monthlyTotal, 1_200_000);

// 2. Prepay 10% (2,000만) of 2억 mortgage -> monthly payment drops exactly 10% (120만 -> 108만)
const p20m = sim.simulateDebtPrepayment(mortgage, 20_000_000, { todayIso: "2026-12-21" });
assert.equal(p20m.after.monthlyTotal, 1_080_000);
assert.equal(p20m.monthlyDelta, -120_000);
assert.equal(p20m.before.monthlyInterest, 700_000);
assert.equal(p20m.after.monthlyInterest, 630_000);
assert.equal(p20m.annualInterestSaved, 840_000);
assert.ok(p20m.totalInterestSaved > 8_000_000, "20yr total interest saved should be > 8M");
assert.ok(p20m.keepPaymentOption && p20m.keepPaymentOption.monthsShortened > 24);

// 3. Full payoff -> monthly payment becomes 0
const full = sim.simulateDebtPrepayment(mortgage, 200_000_000, { todayIso: "2026-12-21" });
assert.equal(full.isFullPayoff, true);
assert.equal(full.after.monthlyTotal, 0);
assert.equal(full.monthlyDelta, -1_200_000);

// 4. Rate reduction (-0.5%p) with 0 prepay lowers monthly payment & interest
const refi = sim.simulateDebtPrepayment(mortgage, 0, {
  rateDeltaPct: -0.5,
  todayIso: "2026-12-21",
});
assert.ok(refi.monthlyDelta < -40_000, "0.5%p lower rate on 2억 should cut monthly payment by >4만원");
assert.ok(refi.annualInterestSaved > 950_000);

// 5. Bullet loan (6% on 2,000만): prepay 1,000만 -> monthly interest drops 50% (10만 -> 5만)
const bul = sim.simulateDebtPrepayment(credit, 10_000_000, { todayIso: "2026-12-21" });
assert.equal(bul.before.monthlyTotal, 100_000);
assert.equal(bul.after.monthlyTotal, 50_000);
assert.equal(bul.monthlyDelta, -50_000);
assert.equal(bul.annualInterestSaved, 600_000);

// 6. Equal principal loan (600만, 20만/mo principal): prepay 300만 -> principal drops 50% (20만 -> 10만)
const eqp = sim.simulateDebtPrepayment(student, 3_000_000, { todayIso: "2026-12-21" });
assert.equal(eqp.before.monthlyPrincipal, 200_000);
assert.equal(eqp.after.monthlyPrincipal, 100_000);
assert.ok(eqp.monthlyDelta < -100_000);

// 7. Cross-debt comparison with 1,000만: credit (6%) saves highest annual interest; student (600만 full payoff -> -20.8만/mo) drops monthly payment most!
const cmp = sim.comparePrepaymentAcrossDebts([mortgage, credit, student], 10_000_000, "2026-12-21");
assert.equal(cmp.bestAnnualInterest.debtId, "d-cred");
assert.equal(cmp.bestMonthlyDrop.debtId, "d-stu");

console.log("debt simulator unit tests ok", {
  p20mMonthlyDelta: p20m.monthlyDelta,
  p20mTotalInterestSaved: p20m.totalInterestSaved,
  shortenMonths: p20m.keepPaymentOption.monthsShortened,
  refiMonthlyDelta: refi.monthlyDelta,
});
