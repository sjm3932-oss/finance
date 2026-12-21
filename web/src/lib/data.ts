import {
  AccountRow,
  HoldingRow,
  PriceRow,
  OtherAssetRow,
  DailySnap,
  WealthAlert,
  DebtRow,
  DepositRow,
  buildLiveHoldings,
  computeNetWorth,
  aggregateByTicker,
  accountIdsForInstitution,
  filterDebtsForScope,
  filterLiveByAccountAndOwnership,
  monthlySummaryStats,
  debtsDueSoon,
  depositsDueSoon,
  institutionsFromAccounts,
} from "@/lib/portfolio";
import { createClient } from "@/lib/supabase/server";
import { monthStartKst, todayKst } from "@/lib/dates";

export type PortfolioFilters = {
  ownership?: string | null;
  institution?: string | null;
  sub?: string | null;
};

export type PortfolioLoadOptions = {
  includeSnaps?: boolean;
  includeAlerts?: boolean;
  includeRealized?: boolean;
};

export type YtdRealizedEntry = {
  event_date: string;
  pnl_kind: string;
  pnl_krw: number;
  account_id: string | null;
};

export class DataLoadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DataLoadError";
  }
}

async function safeSelectResult<T>(
  run: () => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  opts?: { optional?: boolean; label?: string }
): Promise<{ rows: T[]; failed: boolean }> {
  const label = opts?.label || "query";
  try {
    const { data, error } = await run();
    if (error) {
      console.error(`[data] ${label}:`, error.message);
      if (opts?.optional) return { rows: [], failed: true };
      throw new DataLoadError(`데이터 로드 실패 (${label}): ${error.message}`);
    }
    return { rows: data || [], failed: false };
  } catch (e) {
    if (e instanceof DataLoadError) throw e;
    console.error(`[data] ${label}:`, e);
    if (opts?.optional) return { rows: [], failed: true };
    throw new DataLoadError(
      `데이터 로드 실패 (${label}): ${e instanceof Error ? e.message : "unknown"}`
    );
  }
}

async function safeSelect<T>(
  run: () => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  opts?: { optional?: boolean; label?: string }
): Promise<T[]> {
  const res = await safeSelectResult(run, opts);
  return res.rows;
}

export async function loadPortfolioSnapshot(
  filters: PortfolioFilters = {},
  opts: PortfolioLoadOptions = {}
) {
  const supabase = await createClient();
  const ownership =
    filters.ownership && ["joint", "mine", "spouse"].includes(filters.ownership)
      ? filters.ownership
      : null;
  const institution =
    filters.institution && filters.institution !== "전체"
      ? filters.institution
      : null;
  const sub = filters.sub && filters.sub !== "전체" ? filters.sub : null;

  const includeSnaps = opts.includeSnaps !== false;
  const includeAlerts = opts.includeAlerts !== false;
  const includeRealized = opts.includeRealized !== false;

  const monthIso = monthStartKst();
  const yearStartIso = `${todayKst().slice(0, 4)}-01-01`;

  const [
    accountsRes,
    holdings,
    priceRows,
    debtsRes,
    otherRes,
    depositRes,
    snaps,
    alerts,
    realizedRes,
  ] = await Promise.all([
    safeSelectResult<AccountRow>(
      () =>
        supabase
          .from("accounts")
          .select("id,institution,account_type,currency,ownership,cash_balance,memo"),
      { optional: true, label: "accounts" }
    ),
    safeSelect<HoldingRow>(() => supabase.from("holdings").select("*"), {
      label: "holdings",
    }),
    safeSelect<PriceRow>(
      () =>
        supabase.from("market_prices").select("ticker,price,currency,updated_at"),
      { optional: true, label: "market_prices" }
    ),
    safeSelectResult<DebtRow>(
      () =>
        supabase
          .from("debts")
          .select(
            "id,lender,principal,original_principal,due_date,ownership,account_id,interest_rate,debt_kind,repayment_method,rate_type,payment_day,monthly_payment,start_date,account_number,memo"
          ),
      { optional: true, label: "debts" }
    ),
    safeSelectResult<OtherAssetRow>(
      () =>
        supabase
          .from("other_assets")
          .select("id,name,asset_kind,value_krw,cost_krw,ownership,memo,updated_at"),
      { optional: true, label: "other_assets" }
    ),
    safeSelectResult<DepositRow>(
      () =>
        supabase
          .from("deposits")
          .select(
            "id,institution,name,deposit_kind,principal,current_value,monthly_amount,interest_rate,start_date,maturity_date,balance_as_of,payment_day,ownership,memo"
          )
          .order("maturity_date"),
      { optional: true, label: "deposits" }
    ),
    includeSnaps
      ? safeSelect<DailySnap>(
          () =>
            supabase
              .from("daily_snapshots")
              .select(
                "snapshot_date,net_assets,total_investment,total_debt,total_cash,total_other,total_deposits"
              )
              .order("snapshot_date", { ascending: false })
              .limit(400),
          { optional: true, label: "daily_snapshots" }
        )
      : Promise.resolve<DailySnap[]>([]),
    includeAlerts
      ? safeSelect<WealthAlert>(
          () =>
            supabase
              .from("wealth_alert_events")
              .select("id,alert_kind,title,body,created_at")
              .eq("acknowledged", false)
              .order("created_at", { ascending: false })
              .limit(10),
          { optional: true, label: "wealth_alerts" }
        )
      : Promise.resolve<WealthAlert[]>([]),
    includeRealized
      ? safeSelectResult<{
          event_date?: string | null;
          pnl_kind?: string | null;
          pnl?: number | null;
          currency?: string | null;
          account_id?: string | null;
        }>(
          () =>
            supabase
              .from("v_total_realized_pnl")
              .select("event_date,pnl_kind,pnl,currency,account_id")
              .gte("event_date", yearStartIso),
          { optional: true, label: "v_total_realized_pnl" }
        )
      : Promise.resolve({
          rows: [] as Array<{
            event_date?: string | null;
            pnl_kind?: string | null;
            pnl?: number | null;
            currency?: string | null;
            account_id?: string | null;
          }>,
          failed: false,
        }),
  ]);

  // Only run legacy-schema fallbacks when the primary query actually errored (never when a table is simply empty).
  let accountRows = accountsRes.rows;
  if (accountsRes.failed) {
    const r2 = await safeSelectResult<AccountRow>(
      () =>
        supabase
          .from("accounts")
          .select("id,institution,account_type,currency,ownership,cash_balance"),
      { optional: true, label: "accounts-no-memo" }
    );
    if (!r2.failed) {
      accountRows = r2.rows.map((a) => ({ ...a, memo: null }));
    } else {
      const r3 = await safeSelectResult<AccountRow>(
        () =>
          supabase
            .from("accounts")
            .select("id,institution,account_type,currency,ownership"),
        { optional: true, label: "accounts-ownership" }
      );
      if (!r3.failed) {
        accountRows = r3.rows.map((a) => ({ ...a, cash_balance: 0, memo: null }));
      } else {
        accountRows = (
          await safeSelect<AccountRow>(
            () =>
              supabase
                .from("accounts")
                .select("id,institution,account_type,currency"),
            { label: "accounts-lean" }
          )
        ).map((a) => ({ ...a, ownership: "mine", cash_balance: 0, memo: null }));
      }
    }
  }

  let debts = debtsRes.rows;
  if (debtsRes.failed) {
    const d2 = await safeSelectResult<DebtRow>(
      () =>
        supabase
          .from("debts")
          .select("id,lender,principal,due_date,ownership,account_id,interest_rate,debt_kind"),
      { optional: true, label: "debts-no-meta" }
    );
    if (!d2.failed) {
      debts = d2.rows;
    } else {
      debts = (
        await safeSelect<{ principal: number | null }>(
          () => supabase.from("debts").select("principal"),
          { optional: true, label: "debts-lean" }
        )
      ).map((d) => ({
        lender: null,
        principal: d.principal,
        due_date: null,
      }));
    }
  }

  let otherAssets = otherRes.rows;
  if (otherRes.failed) {
    const r1 = await safeSelectResult<OtherAssetRow>(
      () =>
        supabase
          .from("other_assets")
          .select("id,name,asset_kind,value_krw,cost_krw,ownership,memo"),
      { optional: true, label: "other_assets-no-updated-at" }
    );
    if (!r1.failed) {
      otherAssets = r1.rows.map((a) => ({ ...a, updated_at: null }));
    } else {
      const r2 = await safeSelectResult<OtherAssetRow>(
        () =>
          supabase
            .from("other_assets")
            .select("id,name,asset_kind,value_krw,ownership,memo"),
        { optional: true, label: "other_assets-no-cost" }
      );
      if (!r2.failed) {
        otherAssets = r2.rows.map((a) => ({
          ...a,
          cost_krw: null,
          updated_at: null,
        }));
      } else {
        otherAssets = await safeSelect<OtherAssetRow>(
          () => supabase.from("other_assets").select("value_krw,ownership"),
          { optional: true, label: "other_assets-lean" }
        );
      }
    }
  }

  let depositsLoaded = depositRes.rows;
  if (depositRes.failed) {
    const r1 = await safeSelectResult<DepositRow>(
      () =>
        supabase
          .from("deposits")
          .select(
            "id,institution,name,deposit_kind,principal,current_value,monthly_amount,interest_rate,start_date,maturity_date,balance_as_of,ownership,memo"
          )
          .order("maturity_date"),
      { optional: true, label: "deposits-no-payment-day" }
    );
    if (!r1.failed) {
      depositsLoaded = r1.rows.map((d) => ({ ...d, payment_day: null }));
    } else {
      const r2 = await safeSelectResult<DepositRow>(
        () =>
          supabase
            .from("deposits")
            .select(
              "id,institution,name,deposit_kind,principal,current_value,monthly_amount,interest_rate,start_date,maturity_date,ownership,memo"
            )
            .order("maturity_date"),
        { optional: true, label: "deposits-no-balance-as-of" }
      );
      if (!r2.failed) {
        depositsLoaded = r2.rows.map((d) => ({
          ...d,
          balance_as_of: null,
          payment_day: null,
        }));
      } else {
        depositsLoaded = (
          await safeSelect<DepositRow>(
            () =>
              supabase
                .from("deposits")
                .select(
                  "id,institution,name,deposit_kind,principal,current_value,interest_rate,start_date,maturity_date,ownership,memo"
                )
                .order("maturity_date"),
            { optional: true, label: "deposits-no-monthly" }
          )
        ).map((d) => ({
          ...d,
          monthly_amount: 0,
          balance_as_of: null,
          payment_day: null,
        }));
      }
    }
  }

  let realizedRows = realizedRes.rows;
  if (includeRealized && realizedRes.failed) {
    realizedRows = await safeSelect<{
      event_date?: string | null;
      pnl?: number | null;
      currency?: string | null;
    }>(
      () =>
        supabase
          .from("v_total_realized_pnl")
          .select("event_date,pnl,currency")
          .gte("event_date", yearStartIso),
      { optional: true, label: "v_total_realized_pnl-lean" }
    );
  }

  const usd = priceRows.find((p) => p.ticker === "USDKRW");
  const usdkrw = usd ? Number(usd.price) : null;

  const realizedYtd: YtdRealizedEntry[] = realizedRows.map((r) => {
    const raw = Number(r.pnl ?? 0);
    const isUsd = String(r.currency || "KRW").toUpperCase() === "USD";
    return {
      event_date: String(r.event_date || "").slice(0, 10),
      pnl_kind: String(r.pnl_kind || "trade_realized"),
      pnl_krw: isUsd ? (usdkrw ? raw * usdkrw : 0) : raw,
      account_id: r.account_id ? String(r.account_id) : null,
    };
  });

  const liveAll = buildLiveHoldings(holdings, accountRows, priceRows, usdkrw);
  const accountIds = accountIdsForInstitution(accountRows, institution, sub);

  const allowedRealizedIds = (() => {
    if (accountIds) return new Set(accountIds);
    if (ownership) {
      return new Set(
        accountRows
          .filter((a) => (a.ownership || "joint") === ownership)
          .map((a) => a.id)
      );
    }
    return null;
  })();

  const realizedMonthRows = realizedYtd.filter((r) => {
    if (r.event_date < monthIso) return false;
    if (r.pnl_kind === "interest_expense") return false;
    if (allowedRealizedIds) {
      return !!r.account_id && allowedRealizedIds.has(r.account_id);
    }
    return true;
  });
  const realizedMonth = realizedMonthRows.length
    ? realizedMonthRows.reduce((s, r) => s + r.pnl_krw, 0)
    : null;

  const totalDebt = filterDebtsForScope(debts, {
    ownership,
    accountIds,
    institution,
    sub,
  }).reduce((s, d) => s + Number(d.principal || 0), 0);

  const nw = computeNetWorth({
    live: liveAll,
    accounts: accountRows,
    otherAssets,
    deposits: depositsLoaded,
    debts,
    totalDebt,
    usdkrw,
    accountIds,
    ownership,
    institution,
    sub,
  });

  const live = filterLiveByAccountAndOwnership(
    liveAll,
    accountRows,
    accountIds,
    ownership
  );
  const byTicker = aggregateByTicker(live).sort(
    (a, b) => (b.value_krw || 0) - (a.value_krw || 0)
  );

  const investCost = live.reduce((s, r) => s + (r.cost_krw || 0), 0);
  const returnPct =
    investCost > 0 ? ((nw.invest - investCost) / investCost) * 100 : null;

  const snapsAsc = [...snaps].reverse();
  const monthly = monthlySummaryStats({
    liveNet: nw.net,
    snaps: snapsAsc,
    realizedMonth,
  });

  const dueDebts = includeAlerts ? debtsDueSoon(debts, 30) : [];
  const displayAlerts: WealthAlert[] = [...alerts];
  for (const d of dueDebts) {
    const title = `부채 만기 임박 · ${d.lender || "부채"}`;
    if (displayAlerts.some((a) => a.title === title)) continue;
    displayAlerts.push({
      id: `due-${d.id || d.due}`,
      alert_kind: "debt_due",
      title,
      body: `${d.due} (${d.days}일 후) · 잔금 ${Number(d.principal || 0).toLocaleString("ko-KR")}원`,
    });
  }
  if (includeAlerts) {
    for (const d of depositsDueSoon(nw.deposit_rows, 30)) {
      const title = `예적금 만기 임박 · ${d.name || d.institution || "예적금"}`;
      if (displayAlerts.some((a) => a.title === title)) continue;
      displayAlerts.push({
        id: `dep-due-${d.id || d.due}`,
        alert_kind: "debt_due",
        title,
        body: `${d.due} (${d.days}일 후) · ${Number(d.current_value || d.principal || 0).toLocaleString("ko-KR")}원`,
      });
    }

    // Periodic valuation check reminder for 부동산·연금·보험 (90+ days since last update)
    const todayIso = todayKst();
    for (const o of otherAssets) {
      if (!o.id || !o.updated_at) continue;
      if (!["real_estate", "pension", "insurance"].includes(o.asset_kind || "")) {
        continue;
      }
      if (!(Number(o.value_krw || 0) > 0)) continue;
      const updatedIso = String(o.updated_at).slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(updatedIso)) continue;
      const [y1, m1, d1] = updatedIso.split("-").map(Number);
      const [y2, m2, d2] = todayIso.split("-").map(Number);
      const daysOld = Math.round(
        (Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000
      );
      if (daysOld < 90) continue;
      const kindLabel =
        o.asset_kind === "real_estate"
          ? "부동산 시세 점검"
          : o.asset_kind === "pension"
            ? "연금 평가액 점검"
            : "보험 평가액 점검";
      const title = `${kindLabel} · ${o.name || "기타자산"}`;
      if (displayAlerts.some((a) => a.title === title)) continue;
      displayAlerts.push({
        id: `stale-asset-${o.id}`,
        alert_kind: "asset_stale",
        title,
        body: `마지막 갱신 ${updatedIso} (${daysOld}일 경과) · 기타자산 화면에서 시세 갱신 또는 변동 없음 확인`,
      });
    }
  }

  const cashAccounts = accountRows
    .filter((a) => {
      if (accountIds && !accountIds.includes(a.id)) return false;
      if (ownership && (a.ownership || "joint") !== ownership) return false;
      return Number(a.cash_balance || 0) !== 0;
    })
    .map((a) => ({
      id: a.id,
      institution: a.institution || "계좌",
      account_type: a.account_type || "brokerage",
      ownership: a.ownership || "joint",
      currency: (a.currency || "KRW").toUpperCase(),
      cash_balance: Number(a.cash_balance || 0),
      memo: a.memo || null,
    }));

  return {
    live,
    liveAll,
    byTicker,
    accounts: accountRows,
    institutions: institutionsFromAccounts(accountRows),
    otherAssets: nw.other_rows,
    otherAssetsAll: otherAssets,
    deposits: nw.deposit_rows,
    depositsAll: depositsLoaded,
    debtsAll: debts,
    cashAccounts,
    nw,
    usdkrw,
    returnPct,
    latestSnap: snaps[0] || null,
    snaps: snapsAsc,
    monthly,
    realizedYtd,
    alerts: displayAlerts,
    filters: {
      ownership: ownership || "전체",
      institution: institution || "전체",
    },
  };
}
