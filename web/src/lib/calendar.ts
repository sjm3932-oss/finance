import {
  addCalendarDays,
  calendarDaysBetween,
  parseIsoDate,
  todayKst,
} from "@/lib/dates";
import { DEBT_KIND_KO, toKrwAmount, type DividendRow } from "@/lib/insights";
import { fmtKrw, tradeNotional } from "@/lib/money";
import {
  DEPOSIT_KIND_KO,
  depositBalance,
  depositExpectedInterest,
  installmentProgress,
  isMonthlyDeposit,
  type AccountRow,
  type DebtRow,
  type DepositRow,
  type LiveHolding,
} from "@/lib/portfolio";
import { estimateMonthlyDebtCashflow } from "@/lib/record";
import { buildNameIndex, lookupAssetName, normalizeKrTicker } from "@/lib/tickers";

export type CalendarEventCategory =
  | "debt_payment"
  | "deposit_payment"
  | "maturity"
  | "dividend"
  | "custom"
  | "trade";

export type CalendarEventDirection = "inflow" | "outflow" | "transfer" | "info";

export type CalendarEventStatus = "completed" | "scheduled" | "estimated" | "overdue";

export type CalendarOwnership = "mine" | "spouse" | "joint";

export type CalendarDebtTx = {
  id: string;
  debt_id: string;
  tx_date: string;
  tx_type: string;
  amount: number | null;
  principal_portion?: number | null;
  interest_portion?: number | null;
  memo?: string | null;
};

export type CalendarTrade = {
  id?: string;
  account_id: string;
  trade_date: string;
  ticker: string;
  trade_type: string;
  price: number | null;
  quantity: number | null;
  fee?: number | null;
  currency?: string | null;
  realized_pnl?: number | null;
};

export type CustomScheduleRow = {
  id: string;
  title: string;
  schedule_kind: string;
  direction: string;
  amount_krw: number | null;
  recurrence: string;
  event_date: string;
  ownership: string | null;
  memo?: string | null;
};

export type CalendarEvent = {
  id: string;
  date: string;
  category: CalendarEventCategory;
  direction: CalendarEventDirection;
  status: CalendarEventStatus;
  title: string;
  subtitle: string;
  amountKrw: number;
  originalAmount?: number | null;
  currency?: string | null;
  ownership: CalendarOwnership;
  badge: string;
  href?: string;
  daysUntil?: number;
  meta?: {
    ticker?: string;
    debtId?: string;
    depositId?: string;
    scheduleId?: string;
    scheduleKind?: string;
    recurrence?: string;
    interestKrw?: number;
    principalKrw?: number;
    cadenceLabel?: string;
    isDebtMaturity?: boolean;
  };
};

export type CalendarInput = {
  accounts: AccountRow[];
  liveAll: LiveHolding[];
  debts: DebtRow[];
  debtTxs: CalendarDebtTx[];
  deposits: DepositRow[];
  dividends: DividendRow[];
  schedules?: CustomScheduleRow[];
  trades?: CalendarTrade[];
  usdkrw: number | null;
  todayIso?: string;
};

export type MonthCashflowSummary = {
  inflowKrw: number;
  estimatedInflowKrw: number;
  outflowKrw: number;
  transferKrw: number;
  remainingOutflowKrw: number;
  maturityCount: number;
  overdueCount: number;
  eventCount: number;
};

export type CalendarGridCell = {
  date: string;
  day: number;
  inMonth: boolean;
  dow: number; // 0 = Sun .. 6 = Sat
};

export const CALENDAR_CATEGORY_KO: Record<CalendarEventCategory, string> = {
  debt_payment: "대출",
  deposit_payment: "예적금",
  maturity: "만기",
  dividend: "배당",
  custom: "세금·일정",
  trade: "매매",
};

export const SCHEDULE_KIND_KO: Record<string, string> = {
  tax: "세금",
  insurance: "보험",
  real_estate: "부동산",
  income: "수입",
  other: "기타 일정",
};

export const RECURRENCE_KO: Record<string, string> = {
  once: "1회",
  monthly: "매월",
  yearly: "매년",
};

function normOwnership(v: string | null | undefined): CalendarOwnership {
  if (v === "mine" || v === "spouse") return v;
  return "joint";
}

function normTicker(t: string | null | undefined): string {
  const raw = String(t || "").trim();
  if (!raw) return "";
  return (normalizeKrTicker(raw) || raw).toUpperCase();
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function formatYm(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}`;
}

export function shiftYearMonth(
  year: number,
  month: number,
  deltaMonths: number
): { year: number; month: number } {
  const total = year * 12 + (month - 1) + deltaMonths;
  const nextYear = Math.floor(total / 12);
  const nextMonth = ((total % 12) + 12) % 12 + 1;
  return { year: nextYear, month: nextMonth };
}

export function clampDayOfMonth(year: number, month: number, day: number): string {
  const maxDay = daysInMonth(year, month);
  const safeDay = Math.max(1, Math.min(Math.trunc(day), maxDay));
  return `${formatYm(year, month)}-${String(safeDay).padStart(2, "0")}`;
}

export function buildMonthGrid(year: number, month: number): CalendarGridCell[] {
  const firstDow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const totalDays = daysInMonth(year, month);
  const prev = shiftYearMonth(year, month, -1);
  const prevDays = daysInMonth(prev.year, prev.month);
  const next = shiftYearMonth(year, month, 1);

  const cells: CalendarGridCell[] = [];
  for (let i = firstDow - 1; i >= 0; i--) {
    const d = prevDays - i;
    cells.push({
      date: `${formatYm(prev.year, prev.month)}-${String(d).padStart(2, "0")}`,
      day: d,
      inMonth: false,
      dow: cells.length % 7,
    });
  }
  for (let d = 1; d <= totalDays; d++) {
    cells.push({
      date: `${formatYm(year, month)}-${String(d).padStart(2, "0")}`,
      day: d,
      inMonth: true,
      dow: cells.length % 7,
    });
  }
  const trailingCount = (7 - (cells.length % 7)) % 7;
  for (let d = 1; d <= trailingCount; d++) {
    cells.push({
      date: `${formatYm(next.year, next.month)}-${String(d).padStart(2, "0")}`,
      day: d,
      inMonth: false,
      dow: cells.length % 7,
    });
  }
  return cells;
}

function median(nums: number[]): number {
  if (!nums.length) return 0;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

function ymDiff(fromYm: string, toYm: string): number {
  const [y1, m1] = fromYm.split("-").map(Number);
  const [y2, m2] = toYm.split("-").map(Number);
  return (y2 - y1) * 12 + (m2 - m1);
}

const CATEGORY_ORDER: Record<CalendarEventCategory, number> = {
  maturity: 0,
  debt_payment: 1,
  custom: 2,
  deposit_payment: 3,
  dividend: 4,
  trade: 5,
};

function sortEvents(events: CalendarEvent[]): CalendarEvent[] {
  return [...events].sort((a, b) => {
    const dateCmp = a.date.localeCompare(b.date);
    if (dateCmp !== 0) return dateCmp;
    const catCmp = CATEGORY_ORDER[a.category] - CATEGORY_ORDER[b.category];
    if (catCmp !== 0) return catCmp;
    return b.amountKrw - a.amountKrw;
  });
}

function shortLender(lender: string | null | undefined): string {
  const s = (lender || "").trim();
  if (!s) return "대출";
  return s.replace(/^한국장학재단\s*학자금대출\s*/, "학자금 ");
}

function matchesOwner(
  itemOwner: CalendarOwnership,
  filterOwner?: string | null
): boolean {
  if (!filterOwner || filterOwner === "전체") return true;
  if (filterOwner === "mine" || filterOwner === "spouse") {
    return itemOwner === filterOwner;
  }
  return true;
}

type DivBucket = {
  ym: string;
  amount: number;
  day: number;
  currency: string;
  name: string | null;
};

type DividendSeries = {
  ticker: string;
  accountId: string | null;
  ownership: CalendarOwnership;
  displayName: string;
  buckets: DivBucket[];
};

function detectDividendCadence(buckets: DivBucket[]): {
  interval: number;
  label: string;
  estAmount: number;
  estDay: number;
  lastYm: string;
  currency: string;
} | null {
  if (!buckets.length) return null;
  const sorted = [...buckets].sort((a, b) => a.ym.localeCompare(b.ym));
  const last = sorted[sorted.length - 1];

  let interval = 12;
  let label = "연배당 추정";
  if (sorted.length >= 2) {
    const gaps: number[] = [];
    for (let i = 1; i < sorted.length; i++) {
      const g = ymDiff(sorted[i - 1].ym, sorted[i].ym);
      if (g > 0) gaps.push(g);
    }
    const recentGaps = gaps.slice(-5);
    const medGap = recentGaps.length ? median(recentGaps) : 12;
    if (medGap <= 1.5) {
      interval = 1;
      label = "월배당 추정";
    } else if (medGap <= 4) {
      interval = 3;
      label = "분기배당 추정";
    } else if (medGap <= 7.5) {
      interval = 6;
      label = "반기배당 추정";
    } else {
      interval = 12;
      label = "연배당 추정";
    }
  }

  const recentForAmt =
    interval === 1 ? sorted.slice(-3) : interval === 3 ? sorted.slice(-2) : sorted.slice(-1);
  const estAmount =
    recentForAmt.reduce((s, b) => s + b.amount, 0) / recentForAmt.length;
  const estDay = Math.round(median(sorted.slice(-3).map((b) => b.day)));

  return {
    interval,
    label,
    estAmount,
    estDay: Math.max(1, Math.min(31, estDay || 15)),
    lastYm: last.ym,
    currency: last.currency,
  };
}

export function buildMonthCalendarEvents(
  input: CalendarInput,
  year: number,
  month: number,
  opts?: { ownership?: string | null; includeTrades?: boolean }
): CalendarEvent[] {
  const todayIso = input.todayIso || todayKst();
  const todayYm = todayIso.slice(0, 7);
  const targetYm = formatYm(year, month);
  const filterOwner = opts?.ownership || null;
  const includeTrades = opts?.includeTrades === true;

  const accountById = new Map(input.accounts.map((a) => [a.id, a]));
  const debtById = new Map(
    input.debts
      .filter((d): d is DebtRow & { id: string } => Boolean(d.id))
      .map((d) => [d.id, d])
  );
  const names = buildNameIndex([
    ...input.liveAll.map((h) => ({ ticker: h.ticker, name: h.name })),
    ...input.dividends.map((d) => ({ ticker: d.ticker, name: d.name })),
  ]);

  const events: CalendarEvent[] = [];

  // ---------------------------------------------------------------------------
  // 1. Debt transactions (recorded in targetYm) + scheduled monthly payments
  // ---------------------------------------------------------------------------
  const paidDebtIdsInMonth = new Set<string>();
  const outflowTxTypes = new Set(["payment", "repayment", "decrease"]);

  for (const tx of input.debtTxs) {
    const txDate = String(tx.tx_date || "").slice(0, 10);
    if (!txDate.startsWith(targetYm)) continue;
    if (!outflowTxTypes.has(tx.tx_type)) continue;
    const debt = debtById.get(tx.debt_id);
    const ownership = normOwnership(debt?.ownership);
    if (!matchesOwner(ownership, filterOwner)) continue;

    paidDebtIdsInMonth.add(tx.debt_id);
    const amountKrw = Math.max(0, Number(tx.amount || 0));
    const principalKrw = Math.max(0, Number(tx.principal_portion || 0));
    const interestKrw = Math.max(0, Number(tx.interest_portion || 0));
    const parts: string[] = [];
    if (principalKrw > 0) parts.push(`원금 ${fmtKrw(principalKrw)}`);
    if (interestKrw > 0) parts.push(`이자 ${fmtKrw(interestKrw)}`);
    if (!parts.length && tx.memo) parts.push(tx.memo);

    events.push({
      id: `debt-tx-${tx.id}`,
      date: txDate,
      category: "debt_payment",
      direction: "outflow",
      status: "completed",
      title: shortLender(debt?.lender),
      subtitle: parts.length ? parts.join(" · ") : "원리금 납부 완료",
      amountKrw,
      currency: "KRW",
      ownership,
      badge: "납부 완료",
      href: "/more/debts",
      meta: {
        debtId: tx.debt_id,
        principalKrw,
        interestKrw,
      },
    });
  }

  // Scheduled monthly debt payments (current & future months only, to avoid noisy fake overdue in past months)
  if (targetYm >= todayYm) {
    for (const d of input.debts) {
      const bal = Number(d.principal || 0);
      if (bal <= 0) continue;
      const ownership = normOwnership(d.ownership);
      if (!matchesOwner(ownership, filterOwner)) continue;
      if (d.id && paidDebtIdsInMonth.has(d.id)) continue;

      const payDayRaw =
        d.payment_day && d.payment_day >= 1 && d.payment_day <= 31
          ? d.payment_day
          : d.start_date && Number(d.monthly_payment || 0) > 0
            ? parseIsoDate(d.start_date)?.[2] ?? null
            : null;
      if (!payDayRaw) continue;

      const scheduledDate = clampDayOfMonth(year, month, payDayRaw);
      const startIso = d.start_date ? String(d.start_date).slice(0, 10) : null;
      const dueIso = d.due_date ? String(d.due_date).slice(0, 10) : null;
      if (startIso && scheduledDate < startIso) continue;
      if (dueIso && scheduledDate > dueIso) continue;

      const cf = estimateMonthlyDebtCashflow(d);
      if (cf.monthlyTotal <= 0) continue;

      const isOverdue = scheduledDate < todayIso;
      const kindKo = DEBT_KIND_KO[d.debt_kind || ""] || "대출";
      const subParts = [kindKo];
      if (cf.monthlyPrincipal > 0) {
        subParts.push(`원금≈${fmtKrw(cf.monthlyPrincipal)}`);
      }
      if (cf.monthlyInterest > 0) {
        subParts.push(`이자≈${fmtKrw(cf.monthlyInterest)}`);
      }

      events.push({
        id: `debt-sched-${d.id || d.lender}-${targetYm}`,
        date: scheduledDate,
        category: "debt_payment",
        direction: "outflow",
        status: isOverdue ? "overdue" : "scheduled",
        title: shortLender(d.lender),
        subtitle: subParts.join(" · "),
        amountKrw: cf.monthlyTotal,
        currency: "KRW",
        ownership,
        badge: isOverdue ? "미기록" : "납부 예정",
        href: "/more/debts",
        meta: {
          debtId: d.id,
          principalKrw: cf.monthlyPrincipal,
          interestKrw: cf.monthlyInterest,
        },
      });
    }
  }

  // Debt maturities
  for (const d of input.debts) {
    const bal = Number(d.principal || 0);
    if (bal <= 0) continue;
    const dueIso = d.due_date ? String(d.due_date).slice(0, 10) : "";
    if (!dueIso.startsWith(targetYm)) continue;
    const ownership = normOwnership(d.ownership);
    if (!matchesOwner(ownership, filterOwner)) continue;

    events.push({
      id: `debt-mat-${d.id || d.lender}-${dueIso}`,
      date: dueIso,
      category: "maturity",
      direction: "info",
      status: dueIso < todayIso ? "completed" : "scheduled",
      title: `${shortLender(d.lender)} 만기`,
      subtitle: `${DEBT_KIND_KO[d.debt_kind || ""] || "대출"} · 잔금 확인·대환 점검`,
      amountKrw: bal,
      currency: "KRW",
      ownership,
      badge: "대출 만기",
      href: "/more/debts",
      meta: {
        debtId: d.id,
        isDebtMaturity: true,
      },
    });
  }

  // ---------------------------------------------------------------------------
  // 2. Deposit monthly payments & maturities
  // ---------------------------------------------------------------------------
  for (const dep of input.deposits) {
    const ownership = normOwnership(dep.ownership);
    if (!matchesOwner(ownership, filterOwner)) continue;
    const label = dep.name || dep.institution || "예적금";
    const kindKo = DEPOSIT_KIND_KO[dep.deposit_kind || ""] || "예적금";
    const startIso = dep.start_date ? String(dep.start_date).slice(0, 10) : "";
    const matIso = dep.maturity_date ? String(dep.maturity_date).slice(0, 10) : "";

    // Monthly installment / subscription payment
    if (isMonthlyDeposit(dep.deposit_kind) && Number(dep.monthly_amount || 0) > 0) {
      const configuredDay =
        dep.payment_day && dep.payment_day >= 1 && dep.payment_day <= 31
          ? dep.payment_day
          : null;
      const startParts = parseIsoDate(startIso);
      const payDay = configuredDay ?? startParts?.[2] ?? null;

      if (payDay) {
        const startYm = startIso ? startIso.slice(0, 7) : null;
        if (!startYm || targetYm >= startYm) {
          let payDate = clampDayOfMonth(year, month, payDay);
          if (startIso && targetYm === startYm && payDate < startIso) {
            payDate = startIso;
          }
          // Skip on or after maturity date (maturity month gets the maturity payout instead)
          const beforeMaturity = !matIso || payDate < matIso;
          if (beforeMaturity) {
            const isPast = payDate <= todayIso;
            events.push({
              id: `dep-pay-${dep.id || label}-${targetYm}`,
              date: payDate,
              category: "deposit_payment",
              direction: "transfer",
              status: isPast ? "completed" : "scheduled",
              title: label,
              subtitle: `${dep.institution || kindKo} · ${kindKo} 월 납입${
                configuredDay ? ` (매월 ${configuredDay}일)` : ""
              }`,
              amountKrw: Math.round(Number(dep.monthly_amount || 0)),
              currency: "KRW",
              ownership,
              badge: isPast ? "납입 반영" : "납입 예정",
              href: "/more/deposits",
              meta: { depositId: dep.id },
            });
          }
        }
      }
    }

    // Deposit maturity
    if (matIso && matIso.startsWith(targetYm)) {
      const prog = installmentProgress(dep, todayIso);
      const expectedInterest = depositExpectedInterest(dep);
      const maturityPayout = prog
        ? prog.maturityValue
        : depositBalance(dep, todayIso) + (expectedInterest ?? 0);
      const interestPart = prog ? prog.maturityInterest : expectedInterest;
      const subParts = [dep.institution || kindKo, `${kindKo} 만기 수령`];
      if (interestPart && interestPart > 0) {
        subParts.push(`예상이자 ${fmtKrw(interestPart)}`);
      }

      events.push({
        id: `dep-mat-${dep.id || label}-${matIso}`,
        date: matIso,
        category: "maturity",
        direction: "inflow",
        status: matIso < todayIso ? "completed" : "scheduled",
        title: `${label} 만기`,
        subtitle: subParts.join(" · "),
        amountKrw: Math.round(maturityPayout),
        currency: "KRW",
        ownership,
        badge: "만기",
        href: "/more/deposits",
        meta: {
          depositId: dep.id,
          interestKrw: interestPart ?? undefined,
          isDebtMaturity: false,
        },
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 3. Confirmed Dividends in targetYm
  // ---------------------------------------------------------------------------
  const confirmedDivKeys = new Set<string>();
  const confirmedDivTickers = new Set<string>();

  for (const div of input.dividends) {
    const payDate = String(div.pay_date || "").slice(0, 10);
    if (!payDate.startsWith(targetYm)) continue;

    const acc = div.account_id ? accountById.get(div.account_id) : null;
    const ownership = normOwnership(acc?.ownership);
    if (!matchesOwner(ownership, filterOwner)) continue;

    const tk = normTicker(div.ticker);
    if (tk) {
      confirmedDivTickers.add(tk);
      confirmedDivKeys.add(`${tk}::${div.account_id || ownership}`);
    }

    const rawAmt = Number(div.amount || 0);
    const ccy = (div.currency || "KRW").toUpperCase();
    const krw = toKrwAmount(rawAmt, ccy, input.usdkrw);
    const displayName =
      lookupAssetName(div.ticker, names) || div.name || div.ticker;

    events.push({
      id: `div-${div.id || `${payDate}-${tk}-${rawAmt}`}`,
      date: payDate,
      category: "dividend",
      direction: "inflow",
      status: "completed",
      title: `${displayName} 배당`,
      subtitle: `${acc?.institution ? `${acc.institution} · ` : ""}${div.ticker}`,
      amountKrw: Math.round(krw),
      originalAmount: rawAmt,
      currency: ccy,
      ownership,
      badge: "확정",
      href: div.ticker ? `/holdings/${encodeURIComponent(div.ticker)}` : "/pnl?tab=dividend",
      meta: { ticker: div.ticker },
    });
  }

  // ---------------------------------------------------------------------------
  // 4. Estimated Future Dividends (for current & future months, held tickers only)
  // ---------------------------------------------------------------------------
  if (targetYm >= todayYm) {
    // Map currently held tickers (qty > 0) by normalized ticker
    const heldByTicker = new Map<
      string,
      Array<{ accountId: string; ownership: CalendarOwnership; name: string; ticker: string; qty: number }>
    >();
    for (const h of input.liveAll) {
      if (!(h.qty > 0)) continue;
      const tk = normTicker(h.ticker);
      if (!tk) continue;
      const list = heldByTicker.get(tk) || [];
      list.push({
        accountId: h.account_id,
        ownership: normOwnership(h.ownership),
        name: h.name || h.ticker,
        ticker: h.ticker,
        qty: h.qty,
      });
      heldByTicker.set(tk, list);
    }

    // Build historical dividend series from payouts <= todayIso within last ~16 months
    const cutoffIso = addCalendarDays(todayIso, -490);
    const seriesMap = new Map<string, DividendSeries>();

    for (const div of input.dividends) {
      const payDate = String(div.pay_date || "").slice(0, 10);
      if (!payDate || payDate > todayIso || payDate < cutoffIso) continue;
      const tk = normTicker(div.ticker);
      if (!tk) continue;
      const heldEntries = heldByTicker.get(tk);
      if (!heldEntries || !heldEntries.length) continue;

      const acc = div.account_id ? accountById.get(div.account_id) : null;
      const matchedHeld =
        (div.account_id
          ? heldEntries.find((h) => h.accountId === div.account_id)
          : null) || heldEntries[0];
      // If account_id was present on the dividend, only project if that account still holds the ticker
      // (or another account with the same owner holds it).
      const ownerFromAcc = acc
        ? normOwnership(acc.ownership)
        : matchedHeld.ownership;
      const ownerStillHolds = heldEntries.some(
        (h) => h.ownership === ownerFromAcc || !div.account_id
      );
      if (!ownerStillHolds) continue;

      const seriesKey = `${tk}::${div.account_id || ownerFromAcc}`;
      const existing = seriesMap.get(seriesKey) || {
        ticker: matchedHeld.ticker,
        accountId: div.account_id || null,
        ownership: ownerFromAcc,
        displayName:
          lookupAssetName(div.ticker, names) || div.name || matchedHeld.name,
        buckets: [],
      };

      const ym = payDate.slice(0, 7);
      const day = parseIsoDate(payDate)?.[2] ?? 15;
      const ccy = (div.currency || "KRW").toUpperCase();
      const rawAmt = Number(div.amount || 0);
      if (!(rawAmt > 0)) continue;

      const bucket = existing.buckets.find((b) => b.ym === ym && b.currency === ccy);
      if (bucket) {
        bucket.amount += rawAmt;
        bucket.day = day;
      } else {
        existing.buckets.push({
          ym,
          amount: rawAmt,
          day,
          currency: ccy,
          name: div.name,
        });
      }
      seriesMap.set(seriesKey, existing);
    }

    for (const [seriesKey, series] of seriesMap.entries()) {
      if (!matchesOwner(series.ownership, filterOwner)) continue;
      const tk = normTicker(series.ticker);
      if (
        confirmedDivKeys.has(seriesKey) ||
        (!series.accountId && confirmedDivTickers.has(tk))
      ) {
        continue;
      }

      const cadence = detectDividendCadence(series.buckets);
      if (!cadence) continue;
      const diff = ymDiff(cadence.lastYm, targetYm);
      if (diff <= 0 || diff % cadence.interval !== 0) continue;

      const estDate = clampDayOfMonth(year, month, cadence.estDay);
      const estKrw = Math.round(
        toKrwAmount(cadence.estAmount, cadence.currency, input.usdkrw)
      );
      if (estKrw <= 0) continue;

      const acc = series.accountId ? accountById.get(series.accountId) : null;
      events.push({
        id: `div-est-${seriesKey}-${targetYm}`,
        date: estDate,
        category: "dividend",
        direction: "inflow",
        status: "estimated",
        title: `${series.displayName} 예상 배당`,
        subtitle: `${cadence.label}${acc?.institution ? ` · ${acc.institution}` : ""}`,
        amountKrw: estKrw,
        originalAmount: cadence.estAmount,
        currency: cadence.currency,
        ownership: series.ownership,
        badge: "예상",
        href: `/holdings/${encodeURIComponent(series.ticker)}`,
        meta: {
          ticker: series.ticker,
          cadenceLabel: cadence.label,
        },
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 5. Custom Household Schedules (세금·보험·부동산 등 반복/단발 일정)
  // ---------------------------------------------------------------------------
  if (input.schedules?.length) {
    for (const sc of input.schedules) {
      const ownership = normOwnership(sc.ownership);
      if (!matchesOwner(ownership, filterOwner)) continue;
      const anchor = parseIsoDate(sc.event_date);
      if (!anchor) continue;
      const [ay, am, ad] = anchor;
      const anchorYm = formatYm(ay, am);

      let occDate: string | null = null;
      if (sc.recurrence === "once") {
        if (anchorYm === targetYm) {
          occDate = `${anchorYm}-${String(ad).padStart(2, "0")}`;
        }
      } else if (sc.recurrence === "monthly") {
        if (targetYm >= anchorYm) {
          occDate = clampDayOfMonth(year, month, ad);
        }
      } else if (sc.recurrence === "yearly") {
        if (month === am && year >= ay) {
          occDate = clampDayOfMonth(year, month, ad);
        }
      }

      if (!occDate) continue;

      const amt = Math.max(0, Math.round(Number(sc.amount_krw || 0)));
      const dir: CalendarEventDirection =
        amt === 0
          ? "info"
          : sc.direction === "inflow"
            ? "inflow"
            : sc.direction === "outflow"
              ? "outflow"
              : "info";
      const kindKo = SCHEDULE_KIND_KO[sc.schedule_kind] || "일정";
      const recKo = RECURRENCE_KO[sc.recurrence] || "";
      const subParts = [kindKo];
      if (recKo && sc.recurrence !== "once") subParts.push(`${recKo} 반복`);
      if (sc.memo) subParts.push(sc.memo);

      events.push({
        id: `custom-${sc.id}-${occDate}`,
        date: occDate,
        category: "custom",
        direction: dir,
        status: occDate < todayIso ? "completed" : "scheduled",
        title: sc.title,
        subtitle: subParts.join(" · "),
        amountKrw: amt,
        currency: "KRW",
        ownership,
        badge: kindKo,
        meta: {
          scheduleId: sc.id,
          scheduleKind: sc.schedule_kind,
          recurrence: sc.recurrence,
        },
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 6. Optional Trades (only when includeTrades = true)
  // ---------------------------------------------------------------------------
  if (includeTrades && input.trades?.length) {
    for (const t of input.trades) {
      const tradeDate = String(t.trade_date || "").slice(0, 10);
      if (!tradeDate.startsWith(targetYm)) continue;
      const acc = accountById.get(t.account_id);
      const ownership = normOwnership(acc?.ownership);
      if (!matchesOwner(ownership, filterOwner)) continue;

      const isSell = t.trade_type === "sell";
      const notional = tradeNotional(t);
      const ccy = (t.currency || "KRW").toUpperCase();
      const krw = Math.round(toKrwAmount(notional, ccy, input.usdkrw));
      const displayName = lookupAssetName(t.ticker, names) || t.ticker;

      events.push({
        id: `trade-${t.id || `${tradeDate}-${t.ticker}-${t.quantity}-${t.price}`}`,
        date: tradeDate,
        category: "trade",
        direction: isSell ? "inflow" : "outflow",
        status: "completed",
        title: `${displayName} ${isSell ? "매도" : "매수"}`,
        subtitle: `${acc?.institution ? `${acc.institution} · ` : ""}${Number(
          t.quantity || 0
        ).toLocaleString("ko-KR")}주`,
        amountKrw: krw,
        originalAmount: notional,
        currency: ccy,
        ownership,
        badge: isSell ? "매도" : "매수",
        href: `/holdings/${encodeURIComponent(t.ticker)}`,
        meta: { ticker: t.ticker },
      });
    }
  }

  return sortEvents(events);
}

export function summarizeMonthCashflow(
  events: CalendarEvent[]
): MonthCashflowSummary {
  let inflowKrw = 0;
  let estimatedInflowKrw = 0;
  let outflowKrw = 0;
  let transferKrw = 0;
  let remainingOutflowKrw = 0;
  let maturityCount = 0;
  let overdueCount = 0;

  for (const e of events) {
    if (e.category === "maturity") maturityCount += 1;
    if (e.status === "overdue") overdueCount += 1;
    if (e.category === "trade") continue;

    if (e.direction === "inflow") {
      inflowKrw += e.amountKrw;
      if (e.status === "estimated") estimatedInflowKrw += e.amountKrw;
    } else if (e.direction === "outflow") {
      outflowKrw += e.amountKrw;
      if (e.status === "scheduled" || e.status === "overdue") {
        remainingOutflowKrw += e.amountKrw;
      }
    } else if (e.direction === "transfer") {
      transferKrw += e.amountKrw;
    }
  }

  return {
    inflowKrw,
    estimatedInflowKrw,
    outflowKrw,
    transferKrw,
    remainingOutflowKrw,
    maturityCount,
    overdueCount,
    eventCount: events.length,
  };
}

export function getUpcomingCalendarEvents(
  input: CalendarInput,
  opts?: { ownership?: string | null; daysAhead?: number; limit?: number }
): CalendarEvent[] {
  const todayIso = input.todayIso || todayKst();
  const daysAhead = opts?.daysAhead ?? 90;
  const endIso = addCalendarDays(todayIso, daysAhead);
  const startParts = parseIsoDate(todayIso);
  if (!startParts) return [];

  const monthsToSpan = Math.max(2, Math.ceil(daysAhead / 28) + 1);
  const all: CalendarEvent[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < monthsToSpan; i++) {
    const { year, month } = shiftYearMonth(startParts[0], startParts[1], i);
    const monthEvents = buildMonthCalendarEvents(input, year, month, {
      ownership: opts?.ownership,
      includeTrades: false,
    });
    for (const ev of monthEvents) {
      if (seen.has(ev.id)) continue;
      const inWindow =
        (ev.date >= todayIso && ev.date <= endIso) || ev.status === "overdue";
      if (!inWindow) continue;
      // Exclude already-completed items from today unless they are maturity/dividend/debt today
      if (ev.date === todayIso || ev.status !== "completed" || ev.category === "maturity") {
        seen.add(ev.id);
        all.push({
          ...ev,
          daysUntil: calendarDaysBetween(todayIso, ev.date),
        });
      }
    }
  }

  const sorted = sortEvents(all).sort((a, b) => {
    // Keep overdue items right at the top, then chronological
    if (a.status === "overdue" && b.status !== "overdue") return -1;
    if (b.status === "overdue" && a.status !== "overdue") return 1;
    const dCmp = a.date.localeCompare(b.date);
    if (dCmp !== 0) return dCmp;
    return CATEGORY_ORDER[a.category] - CATEGORY_ORDER[b.category];
  });

  if (opts?.limit && opts.limit > 0) {
    return sorted.slice(0, opts.limit);
  }
  return sorted;
}

export function formatDdayBadge(daysUntil: number, status?: CalendarEventStatus): string {
  if (status === "overdue") return "미기록";
  if (daysUntil === 0) return "오늘";
  if (daysUntil > 0) return `D-${daysUntil}`;
  return `${Math.abs(daysUntil)}일 전`;
}
