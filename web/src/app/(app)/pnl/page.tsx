import { Suspense } from "react";
import Link from "next/link";
import { PortfolioFilters } from "@/components/PortfolioFilters";
import { PeriodChips, SimpleBarChart, TimeSeriesBarChart } from "@/components/Charts";
import { SignedAmount, SignedPct } from "@/components/SignedValue";
import { loadPortfolioSnapshot } from "@/lib/data";
import {
  loadRealizedRows,
  loadDividendInsights,
} from "@/lib/data-insights";
import { accountIdsForInstitution, filterQuery } from "@/lib/portfolio";
import { aggregateByMonth, PNL_KIND_KO, toKrwAmount } from "@/lib/insights";
import { fmtKrw } from "@/lib/money";
import { todayKst } from "@/lib/dates";
import {
  LAST_12M,
  fillMonthSeries,
  formatMonthTick,
  monthInPeriod,
  monthKeysForPeriod,
  parsePeriodWindow,
  periodLabel,
  periodOptions,
  yearsFromMonthKeys,
} from "@/lib/month-window";

export const dynamic = "force-dynamic";

type PnlTab = "unrealized" | "realized" | "dividend";

export default async function PnlPage({
  searchParams,
}: {
  searchParams: Promise<{
    own?: string;
    inst?: string;
    tab?: string;
    sub?: string;
    year?: string;
    period?: string;
  }>;
}) {
  const sp = await searchParams;
  const tab: PnlTab =
    sp.tab === "realized"
      ? "realized"
      : sp.tab === "dividend"
        ? "dividend"
        : "unrealized";

  const { accounts, byTicker: liveByTicker, usdkrw } = await loadPortfolioSnapshot(
    {
      ownership: sp.own,
      institution: sp.inst,
      sub: sp.sub,
    },
    { includeSnaps: false, includeAlerts: false, includeRealized: false }
  );

  const own =
    sp.own && ["joint", "mine", "spouse"].includes(sp.own) ? sp.own : null;
  const scopedAccounts = own
    ? accounts.filter((a) => (a.ownership || "joint") === own)
    : accounts;
  const instIds = accountIdsForInstitution(
    scopedAccounts,
    sp.inst && sp.inst !== "전체" ? sp.inst : null,
    sp.sub && sp.sub !== "전체" ? sp.sub : null
  );
  const accountIds = instIds ?? (own ? scopedAccounts.map((a) => a.id) : null);

  const [realized, div] = await Promise.all([
    tab === "realized"
      ? loadRealizedRows(usdkrw, accountIds, liveByTicker)
      : Promise.resolve([]),
    tab === "dividend"
      ? loadDividendInsights(usdkrw, accountIds)
      : Promise.resolve({
          rows: [],
          stats: {
            month_krw: 0,
            ytd_krw: 0,
            avg_month_krw: 0,
            expected_krw: 0,
            monthly: [],
          },
        }),
  ]);

  const totalValue = liveByTicker.reduce((s, r) => s + r.value_krw, 0);
  const totalCost = liveByTicker.reduce((s, r) => s + r.cost_krw, 0);
  const totalUnrealized = totalValue - totalCost;
  const totalReturnPct =
    totalCost > 0 ? (totalUnrealized / totalCost) * 100 : null;
  const winners = liveByTicker.filter((r) => r.pnl_krw > 0).length;
  const losers = liveByTicker.filter((r) => r.pnl_krw < 0).length;
  const unrealizedBars = [...liveByTicker]
    .sort((a, b) => Math.abs(b.pnl_krw) - Math.abs(a.pnl_krw))
    .slice(0, 12)
    .map((r) => ({ label: r.name, value: r.pnl_krw }));
  const unrealizedRows = [...liveByTicker].sort((a, b) => b.pnl_krw - a.pnl_krw);
  const holdingQuery = filterQuery(sp);

  const nowYm = todayKst().slice(0, 7);
  const years = yearsFromMonthKeys([
    ...realized.map((r) => r.event_date),
    ...div.rows.map((r) => String(r.pay_date)),
  ]);
  const period = parsePeriodWindow(sp.period || sp.year, years, nowYm);
  const monthKeys = monthKeysForPeriod(period, nowYm);
  const includeYear = new Set(monthKeys.map((m) => m.slice(0, 4))).size > 1;
  const realizedInPeriod = realized.filter((r) =>
    monthInPeriod(r.event_date, monthKeys)
  );
  const dividendsInPeriod = div.rows.filter((r) =>
    monthInPeriod(String(r.pay_date), monthKeys)
  );

  const total = realizedInPeriod.reduce((s, r) => s + r.pnl_krw, 0);
  const byKind = Object.keys(PNL_KIND_KO).map((k) => ({
    label: PNL_KIND_KO[k],
    value: realizedInPeriod
      .filter((r) => r.pnl_kind === k)
      .reduce((s, r) => s + r.pnl_krw, 0),
  }));

  const realizedMonthly = aggregateByMonth(
    realizedInPeriod.map((r) => ({ date: r.event_date, value: r.pnl_krw }))
  );
  const dividendMonthly = aggregateByMonth(
    dividendsInPeriod.map((r) => ({
      date: String(r.pay_date),
      value: toKrwAmount(Number(r.amount || 0), r.currency, usdkrw),
    }))
  );
  const monthlyBars = fillMonthSeries(realizedMonthly, monthKeys).map((m) => ({
    key: m.month,
    label: formatMonthTick(m.month, includeYear),
    value: m.value,
  }));
  const dividendBars = fillMonthSeries(dividendMonthly, monthKeys).map((m) => ({
    key: m.month,
    label: formatMonthTick(m.month, includeYear),
    value: m.value,
  }));

  const byTickerMap = new Map<string, number>();
  for (const r of realizedInPeriod) {
    const label = r.asset_name || r.asset_ref;
    byTickerMap.set(label, (byTickerMap.get(label) || 0) + r.pnl_krw);
  }
  const byTicker = [...byTickerMap.entries()]
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value))
    .slice(0, 12);

  const q = new URLSearchParams();
  if (sp.own) q.set("own", sp.own);
  if (sp.inst) q.set("inst", sp.inst);
  if (sp.sub) q.set("sub", sp.sub);
  if (period !== LAST_12M) q.set("period", period);

  function hrefFor(next: { tab?: PnlTab; period?: string }) {
    const nextQ = new URLSearchParams(q);
    const nextTab = next.tab ?? tab;
    if (nextTab === "unrealized") nextQ.delete("tab");
    else nextQ.set("tab", nextTab);
    const nextPeriod = next.period ?? period;
    if (nextPeriod === LAST_12M) nextQ.delete("period");
    else nextQ.set("period", nextPeriod);
    nextQ.delete("year");
    const s = nextQ.toString();
    return s ? `/pnl?${s}` : "/pnl";
  }

  const periodChips = periodOptions(years, nowYm).map((w) => ({
    id: w.id,
    label: w.label,
    href: hrefFor({ period: w.id }),
    active: w.id === period,
  }));
  const selectedPeriodLabel = periodLabel(period, nowYm);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight">손익</h1>
        <p className="mt-1 text-sm text-muted">평가손익(실시간) · 실현손익 · 배당</p>
      </div>

      <Suspense fallback={null}>
        <PortfolioFilters accounts={accounts} />
      </Suspense>

      <div className="flex gap-1.5">
        {(
          [
            ["unrealized", "평가손익"],
            ["realized", "실현손익"],
            ["dividend", "배당"],
          ] as const
        ).map(([id, label]) => (
          <Link
            key={id}
            href={hrefFor({ tab: id })}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
              tab === id
                ? "bg-brand text-white"
                : "bg-surface text-muted ring-1 ring-line"
            }`}
          >
            {label}
          </Link>
        ))}
      </div>

      {tab === "unrealized" ? (
        <>
          <div className="rounded-2xl border border-line bg-surface p-4 shadow-soft">
            <div className="text-xs font-semibold text-muted">실시간 평가손익</div>
            <p className="mt-0.5 text-[11px] font-medium text-muted">
              보유 잔고 × 현재 시세 기준
            </p>
            <div className="mt-1.5 flex items-baseline gap-2">
              <SignedAmount amount={totalUnrealized} className="text-2xl" />
              <SignedPct value={totalReturnPct} className="text-sm" />
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 border-t border-line pt-3">
              <div>
                <div className="text-[11px] text-muted">평가금액</div>
                <div className="text-sm font-extrabold tabular-nums">
                  {fmtKrw(totalValue)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-muted">매수원금</div>
                <div className="text-sm font-extrabold tabular-nums">
                  {fmtKrw(totalCost)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-muted">수익 종목</div>
                <div className="text-sm font-extrabold tabular-nums text-up">
                  {winners}개
                </div>
              </div>
              <div>
                <div className="text-[11px] text-muted">손실 종목</div>
                <div className="text-sm font-extrabold tabular-nums text-down">
                  {losers}개
                </div>
              </div>
            </div>
          </div>

          <SimpleBarChart
            title="종목별 평가손익"
            subtitle="손익 절대값 상위 12개"
            bars={unrealizedBars}
            signed
          />

          <section className="overflow-hidden rounded-2xl border border-line bg-surface">
            <div className="border-b border-line px-4 py-3 text-sm font-extrabold">
              종목별 상세 ({unrealizedRows.length})
            </div>
            {unrealizedRows.map((r) => {
              const href = holdingQuery
                ? `/holdings/${encodeURIComponent(r.ticker)}?${holdingQuery}`
                : `/holdings/${encodeURIComponent(r.ticker)}`;
              return (
                <Link
                  key={r.ticker}
                  href={href}
                  className="flex items-start justify-between gap-3 border-b border-line px-4 py-3 transition-colors last:border-b-0 active:bg-canvas"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-extrabold tracking-tight">
                      {r.name}
                    </div>
                    <div className="text-xs text-muted">
                      {r.institution} · 원금 {fmtKrw(r.cost_krw)} → 평가{" "}
                      {fmtKrw(r.value_krw)}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <SignedAmount amount={r.pnl_krw} className="text-sm" />
                    <div>
                      <SignedPct value={r.return_pct} className="text-[11px]" />
                    </div>
                  </div>
                </Link>
              );
            })}
            {!unrealizedRows.length ? (
              <p className="px-4 py-8 text-center text-sm text-muted">
                보유 종목이 없습니다.
              </p>
            ) : null}
          </section>
        </>
      ) : tab === "realized" ? (
        <>
          <div className="rounded-2xl border border-line bg-surface p-4 shadow-soft">
            <div className="text-xs font-semibold text-muted">기간 실현손익</div>
            <PeriodChips windows={periodChips} />
            <p className="mt-2 text-[11px] font-semibold text-muted">
              {selectedPeriodLabel}
            </p>
            <div className="mt-1">
              <SignedAmount amount={total} className="text-2xl" />
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {byKind.map((k) => (
                <div key={k.label}>
                  <div className="text-[11px] text-muted">{k.label}</div>
                  <SignedAmount amount={k.value} className="text-sm" />
                </div>
              ))}
            </div>
          </div>
          <TimeSeriesBarChart
            title="월별 실현손익"
            subtitle={selectedPeriodLabel}
            bars={monthlyBars}
            signed
          />
          <SimpleBarChart title="종목별 실현손익" bars={byTicker} signed />
          <section className="overflow-hidden rounded-2xl border border-line bg-surface">
            <div className="border-b border-line px-4 py-3 text-sm font-extrabold">
              실현 원장
            </div>
            {realizedInPeriod.slice(0, 40).map((r, i) => (
              <div
                key={`${r.event_date}-${r.asset_ref}-${i}`}
                className="flex items-start justify-between gap-3 border-b border-line px-4 py-3 last:border-b-0"
              >
                <div className="min-w-0">
                  <div className="text-sm font-extrabold tracking-tight">
                    {r.asset_name}
                  </div>
                  <div className="text-xs text-muted">
                    {r.event_date} · {r.pnl_kind_ko} · {r.detail}
                  </div>
                </div>
                <div className="shrink-0">
                  <SignedAmount amount={r.pnl_krw} className="text-sm" />
                </div>
              </div>
            ))}
            {!realizedInPeriod.length ? (
              <p className="px-4 py-8 text-center text-sm text-muted">
                실현손익 데이터가 없습니다.
              </p>
            ) : null}
          </section>
        </>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ["이번 달 배당", div.stats.month_krw],
                ["올해 배당", div.stats.ytd_krw],
                ["예상 월 배당", div.stats.expected_krw],
                ["최근 12개월 평균", div.stats.avg_month_krw],
              ] as const
            ).map(([label, v]) => (
              <div
                key={label}
                className="rounded-2xl border border-line bg-surface px-3 py-3 shadow-soft"
              >
                <div className="text-[11px] font-semibold text-muted">{label}</div>
                <div className="mt-1">
                  <SignedAmount amount={v} className="text-sm" />
                </div>
              </div>
            ))}
          </div>
          <TimeSeriesBarChart
            title="월별 배당 수입"
            subtitle={selectedPeriodLabel}
            bars={dividendBars}
            windows={periodChips}
            signed
          />
          <section className="overflow-hidden rounded-2xl border border-line bg-surface">
            <div className="border-b border-line px-4 py-3 text-sm font-extrabold">
              최근 배당
            </div>
            {div.rows.slice(0, 40).map((r, i) => {
              const isUsd = String(r.currency || "KRW").toUpperCase() === "USD";
              const krw = toKrwAmount(Number(r.amount) || 0, r.currency, usdkrw);
              return (
                <div
                  key={`${r.pay_date}-${r.ticker}-${i}`}
                  className="flex items-start justify-between gap-3 border-b border-line px-4 py-3 last:border-b-0"
                >
                  <div>
                    <div className="text-sm font-extrabold">
                      {r.name || r.ticker}
                    </div>
                    <div className="text-xs text-muted">
                      {String(r.pay_date).slice(0, 10)} · {r.ticker}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <SignedAmount
                      amount={Number(r.amount)}
                      currency={r.currency}
                      className="text-sm"
                    />
                    {isUsd && usdkrw ? (
                      <div className="text-[11px] font-medium tabular-nums text-muted">
                        ≈ {fmtKrw(Math.abs(krw))}
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })}
            {!div.rows.length ? (
              <p className="px-4 py-8 text-center text-sm text-muted">
                배당 내역이 없습니다.
              </p>
            ) : null}
          </section>
        </>
      )}
    </div>
  );
}
