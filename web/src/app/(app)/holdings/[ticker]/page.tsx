import { notFound } from "next/navigation";
import { loadPortfolioSnapshot } from "@/lib/data";
import { loadTickerHistory } from "@/lib/data-insights";
import { accountIdsForInstitution } from "@/lib/portfolio";
import { fmtMoney, fmtUnitPrice, tradeNotional } from "@/lib/money";
import { NetWorthTrend } from "@/components/NetWorthTrend";
import { SignedAmount, SignedPct } from "@/components/SignedValue";
import {
  Badge,
  Card,
  CardHeader,
  MetricTile,
  MoneyAmount,
  PageIntro,
} from "@/components/ui";

export const dynamic = "force-dynamic";

function safeTicker(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export default async function HoldingDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ ticker: string }>;
  searchParams: Promise<{ inst?: string; own?: string; sub?: string }>;
}) {
  const { ticker: raw } = await params;
  const ticker = safeTicker(raw).trim();
  if (!ticker) notFound();

  const sp = await searchParams;

  // Fetch portfolio snapshot and ticker history in parallel to halve latency.
  const [snap, histAll] = await Promise.all([
    loadPortfolioSnapshot(
      {
        institution: sp.inst,
        ownership: sp.own,
        sub: sp.sub,
      },
      { includeSnaps: false, includeAlerts: false, includeRealized: false }
    ),
    loadTickerHistory(ticker, null),
  ]);

  const { byTicker, accounts, live } = snap;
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
  const agg = byTicker.find((t) => t.ticker === ticker);
  const rows = live.filter((r) => r.ticker === ticker);

  const histTrades = accountIds
    ? histAll.trades.filter((t) => accountIds.includes(String(t.account_id || "")))
    : histAll.trades;
  const histDividends = accountIds
    ? histAll.dividends.filter(
        (d) => d.account_id && accountIds.includes(d.account_id)
      )
    : histAll.dividends;
  const histValueTrend = accountIds
    ? (() => {
        const map = new Map<string, number>();
        for (const s of histAll.snapsRaw || []) {
          if (!accountIds.includes(s.account_id)) continue;
          const d = String(s.snapshot_date).slice(0, 10);
          map.set(d, (map.get(d) || 0) + Number(s.market_value_krw || 0));
        }
        return [...map.entries()]
          .map(([date, value]) => ({ date, value }))
          .sort((a, b) => a.date.localeCompare(b.date));
      })()
    : histAll.valueTrend;

  const snaps = histValueTrend.map((p) => ({
    snapshot_date: p.date,
    net_assets: p.value,
  }));

  const backQ = new URLSearchParams();
  if (sp.own) backQ.set("own", sp.own);
  if (sp.inst) backQ.set("inst", sp.inst);
  if (sp.sub) backQ.set("sub", sp.sub);
  const backHref = backQ.toString()
    ? `/holdings?${backQ.toString()}`
    : "/holdings";

  return (
    <div className="space-y-4">
      <PageIntro
        breadcrumb={{ label: "보유", href: backHref, current: ticker }}
        subtitle={`${agg?.institution || "보유"} · ${agg?.qty?.toLocaleString("ko-KR") || 0}주${agg?.ccy ? ` · ${agg.ccy}` : ""}`}
        action={{ label: "매매·배당 기록", href: "/record?tab=flows" }}
      />

      {agg ? (
        <Card padding="lg">
          <div className="flex items-center justify-between gap-2">
            <h1 className="truncate text-base font-extrabold tracking-tight text-ink">
              {agg.name || ticker}
            </h1>
            <span className="inline-flex shrink-0 items-center rounded-full bg-surface-subtle px-2.5 py-0.5 ring-1 ring-line">
              <SignedPct value={agg.return_pct} className="text-[11px]" />
            </span>
          </div>
          <div className="mt-1.5 leading-tight">
            <MoneyAmount amount={agg.value_krw} className="text-[28px]" />
          </div>
          <div className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold text-muted">
            <span>평가손익</span>
            <SignedAmount amount={agg.pnl_krw} className="text-xs" />
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2 border-t border-line pt-3.5">
            <MetricTile
              label="매수원금"
              value={<MoneyAmount amount={agg.cost_krw} className="text-sm" />}
            />
            <MetricTile
              label="평균매입가"
              value={
                <span className="sensitive-num text-sm font-extrabold tabular-nums text-ink">
                  {fmtUnitPrice(agg.avg, agg.ccy)}
                  <span className="ml-0.5 text-[11px] font-semibold text-muted">
                    {agg.ccy}
                  </span>
                </span>
              }
            />
            <MetricTile
              label="현재가"
              value={
                <span className="sensitive-num text-sm font-extrabold tabular-nums text-ink">
                  {fmtUnitPrice(agg.price, agg.ccy)}
                  <span className="ml-0.5 text-[11px] font-semibold text-muted">
                    {agg.ccy}
                  </span>
                </span>
              }
            />
            <MetricTile
              label="보유 수량"
              value={
                <span className="text-sm font-extrabold tabular-nums text-ink">
                  {agg.qty.toLocaleString("ko-KR")}주
                </span>
              }
            />
          </div>
        </Card>
      ) : null}

      {rows.length > 1 ? (
        <Card padding="none" overflow>
          <CardHeader title="계좌별" count={rows.length} />
          {rows.map((r) => (
            <div
              key={r.account_id}
              className="flex justify-between border-b border-line px-4 py-3 last:border-b-0"
            >
              <div>
                <div className="text-sm font-extrabold text-ink">{r.institution}</div>
                <div className="text-xs text-muted tabular-nums">
                  {r.qty.toLocaleString("ko-KR")}주 · 평단{" "}
                  {fmtUnitPrice(r.avg, r.ccy)}
                </div>
              </div>
              <div className="text-right">
                <div>
                  <MoneyAmount amount={r.value_krw} className="text-sm" />
                </div>
                <SignedPct value={r.return_pct} className="text-[11px]" />
              </div>
            </div>
          ))}
        </Card>
      ) : null}

      {snaps.length >= 2 ? (
        <NetWorthTrend snaps={snaps} title="평가액 추이" />
      ) : (
        <Card>
          <p className="text-xs text-muted">
            종목 평가액 추이 스냅샷이 아직 없습니다.
          </p>
        </Card>
      )}

      <Card padding="none" overflow>
        <CardHeader title="매매 이력" count={histTrades.length} />
        {histTrades.map((t, i) => (
          <div
            key={i}
            className="flex justify-between gap-3 border-b border-line px-4 py-3 last:border-b-0"
          >
            <div>
              <div className="flex items-center gap-1.5">
                <Badge tone={t.trade_type === "sell" ? "down" : "up"}>
                  {t.trade_type === "sell" ? "매도" : "매수"}
                </Badge>
                <span className="text-xs font-bold tabular-nums text-muted">
                  {String(t.trade_date).slice(0, 10)}
                </span>
              </div>
              <div className="mt-0.5 text-xs text-muted tabular-nums">
                {Number(t.quantity).toLocaleString("ko-KR")}주 @{" "}
                {fmtUnitPrice(t.price as number, t.currency as string)}
              </div>
            </div>
            <div className="text-right">
              {t.trade_type === "sell" &&
              t.realized_pnl != null &&
              Number(t.realized_pnl) !== 0 ? (
                <SignedAmount
                  amount={Number(t.realized_pnl)}
                  currency={t.currency as string}
                  className="text-xs"
                />
              ) : (
                <span className="sensitive-num text-xs font-bold tabular-nums text-muted">
                  {fmtMoney(tradeNotional(t), t.currency as string)}
                </span>
              )}
            </div>
          </div>
        ))}
        {!histTrades.length ? (
          <p className="px-4 py-6 text-center text-sm text-muted">매매 이력 없음</p>
        ) : null}
      </Card>

      <Card padding="none" overflow>
        <CardHeader title="배당 이력" count={histDividends.length} />
        {histDividends.map((d, i) => (
          <div
            key={i}
            className="flex justify-between border-b border-line px-4 py-3 last:border-b-0"
          >
            <div>
              <div className="text-sm font-extrabold tabular-nums text-ink">
                {String(d.pay_date).slice(0, 10)}
              </div>
              <div className="text-xs text-muted">{d.memo || "배당"}</div>
            </div>
            <SignedAmount
              amount={Number(d.amount)}
              currency={d.currency}
              className="text-sm"
            />
          </div>
        ))}
        {!histDividends.length ? (
          <p className="px-4 py-6 text-center text-sm text-muted">배당 이력 없음</p>
        ) : null}
      </Card>
    </div>
  );
}
