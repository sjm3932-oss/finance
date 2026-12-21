import { Suspense } from "react";
import Link from "next/link";
import { PortfolioFilters } from "@/components/PortfolioFilters";
import { PeriodChips, SimpleBarChart, TimeSeriesBarChart } from "@/components/Charts";
import { SignedAmount, SignedPct } from "@/components/SignedValue";
import {
  Card,
  CardHeader,
  MetricTile,
  MoneyAmount,
  PageIntro,
  SegmentedNav,
} from "@/components/ui";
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
    <div className="space-y-4">
      <PageIntro subtitle="평가손익(실시간) · 실현손익 · 배당" />

      <Suspense fallback={null}>
        <PortfolioFilters accounts={accounts} />
      </Suspense>

      <SegmentedNav
        label="손익 구분"
        items={(
          [
            ["unrealized", "평가손익"],
            ["realized", "실현손익"],
            ["dividend", "배당"],
          ] as const
        ).map(([id, label]) => ({
          id,
          label,
          href: hrefFor({ tab: id }),
          active: tab === id,
        }))}
      />

      {tab === "unrealized" ? (
        <>
          <Card padding="lg">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-bold text-muted">실시간 평가손익</div>
              <span className="inline-flex items-center rounded-full bg-surface-subtle px-2.5 py-0.5 ring-1 ring-line">
                <SignedPct value={totalReturnPct} className="text-[11px]" />
              </span>
            </div>
            <p className="mt-0.5 text-[11px] font-medium text-muted">
              보유 잔고 × 현재 시세 기준
            </p>
            <div className="mt-1.5 leading-tight">
              <SignedAmount amount={totalUnrealized} className="text-[28px]" />
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2 border-t border-line pt-3.5">
              <MetricTile
                label="평가금액"
                value={<MoneyAmount amount={totalValue} className="text-sm" />}
              />
              <MetricTile
                label="매수원금"
                value={<MoneyAmount amount={totalCost} className="text-sm" />}
              />
              <MetricTile
                label="수익 종목"
                value={
                  <span className="text-sm font-extrabold tabular-nums text-up">
                    {winners}개
                  </span>
                }
              />
              <MetricTile
                label="손실 종목"
                value={
                  <span className="text-sm font-extrabold tabular-nums text-down">
                    {losers}개
                  </span>
                }
              />
            </div>
          </Card>

          <SimpleBarChart
            title="종목별 평가손익"
            subtitle="손익 절대값 상위 12개"
            bars={unrealizedBars}
            signed
          />

          <Card padding="none" overflow>
            <CardHeader title="종목별 상세" count={unrealizedRows.length} />
            {unrealizedRows.map((r) => {
              const href = holdingQuery
                ? `/holdings/${encodeURIComponent(r.ticker)}?${holdingQuery}`
                : `/holdings/${encodeURIComponent(r.ticker)}`;
              return (
                <Link
                  key={r.ticker}
                  href={href}
                  prefetch
                  className="flex items-start justify-between gap-3 border-b border-line px-4 py-3 last:border-b-0 press-row"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-extrabold tracking-tight text-ink">
                      {r.name}
                    </div>
                    <div className="sensitive-num text-xs tabular-nums text-muted">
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
          </Card>
        </>
      ) : tab === "realized" ? (
        <>
          <Card padding="lg">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-bold text-muted">기간 실현손익</div>
              <span className="text-[11px] font-semibold text-muted">
                {selectedPeriodLabel}
              </span>
            </div>
            <div className="mt-1.5 leading-tight">
              <SignedAmount amount={total} className="text-[28px]" />
            </div>
            <PeriodChips windows={periodChips} />
            <div className="mt-4 grid grid-cols-2 gap-2 border-t border-line pt-3.5">
              {byKind.map((k) => (
                <MetricTile
                  key={k.label}
                  label={k.label}
                  value={<SignedAmount amount={k.value} className="text-sm" />}
                />
              ))}
            </div>
          </Card>
          <TimeSeriesBarChart
            title="월별 실현손익"
            subtitle={selectedPeriodLabel}
            bars={monthlyBars}
            signed
          />
          <SimpleBarChart title="종목별 실현손익" bars={byTicker} signed />
          <Card padding="none" overflow>
            <CardHeader title="실현 원장" count={realizedInPeriod.length} />
            {realizedInPeriod.slice(0, 40).map((r, i) => (
              <div
                key={`${r.event_date}-${r.asset_ref}-${i}`}
                className="flex items-start justify-between gap-3 border-b border-line px-4 py-3 last:border-b-0"
              >
                <div className="min-w-0">
                  <div className="text-sm font-extrabold tracking-tight text-ink">
                    {r.asset_name}
                  </div>
                  <div className="text-xs text-muted tabular-nums">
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
          </Card>
        </>
      ) : (
        <>
          <Card padding="lg">
            <div className="text-xs font-bold text-muted">올해 배당 (YTD)</div>
            <div className="mt-1.5 leading-tight">
              <SignedAmount amount={div.stats.ytd_krw} className="text-[28px]" />
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2 border-t border-line pt-3.5">
              <MetricTile
                label="이번 달"
                value={<SignedAmount amount={div.stats.month_krw} className="text-xs" />}
              />
              <MetricTile
                label="예상 월 배당"
                value={<SignedAmount amount={div.stats.expected_krw} className="text-xs" />}
              />
              <MetricTile
                label="12개월 평균"
                value={<SignedAmount amount={div.stats.avg_month_krw} className="text-xs" />}
              />
            </div>
          </Card>
          <TimeSeriesBarChart
            title="월별 배당 수입"
            subtitle={selectedPeriodLabel}
            bars={dividendBars}
            windows={periodChips}
            signed
          />
          <Card padding="none" overflow>
            <CardHeader title="최근 배당" count={div.rows.length} />
            {div.rows.slice(0, 40).map((r, i) => {
              const isUsd = String(r.currency || "KRW").toUpperCase() === "USD";
              const krw = toKrwAmount(Number(r.amount) || 0, r.currency, usdkrw);
              return (
                <div
                  key={`${r.pay_date}-${r.ticker}-${i}`}
                  className="flex items-start justify-between gap-3 border-b border-line px-4 py-3 last:border-b-0"
                >
                  <div>
                    <div className="text-sm font-extrabold text-ink">
                      {r.name || r.ticker}
                    </div>
                    <div className="text-xs text-muted tabular-nums">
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
                      <div className="sensitive-num text-[11px] font-medium tabular-nums text-muted">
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
          </Card>
        </>
      )}
    </div>
  );
}
