import Link from "next/link";
import { notFound } from "next/navigation";
import { loadPortfolioSnapshot } from "@/lib/data";
import { loadTickerHistory } from "@/lib/data-insights";
import { accountIdsForInstitution } from "@/lib/portfolio";
import { fmtKrw, fmtMoney, fmtUnitPrice, tradeNotional } from "@/lib/money";
import { NetWorthTrend } from "@/components/NetWorthTrend";
import { SignedAmount, SignedPct } from "@/components/SignedValue";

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
  const accountIds = accountIdsForInstitution(
    accounts,
    sp.inst && sp.inst !== "전체" ? sp.inst : null,
    sp.sub && sp.sub !== "전체" ? sp.sub : null
  );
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
  const histValueTrend = histAll.valueTrend;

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
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-bold text-muted">
            <Link href={backHref} className="text-brand">
              보유
            </Link>{" "}
            / {ticker}
          </p>
          <h1 className="mt-1 truncate text-xl font-extrabold tracking-tight">
            {agg?.name || ticker}
          </h1>
          <p className="mt-0.5 text-xs text-muted">
            {agg?.institution || "보유"} · {agg?.qty?.toLocaleString("ko-KR") || 0}주
            {agg?.ccy ? ` · ${agg.ccy}` : ""}
          </p>
        </div>
        <Link
          href="/record?tab=flows"
          prefetch
          className="shrink-0 rounded-xl bg-brand px-3 py-2 text-xs font-extrabold text-white transition active:scale-95"
        >
          매매·배당 기록
        </Link>
      </div>

      {agg ? (
        <section className="rounded-2xl border border-line bg-surface p-4 shadow-soft">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-bold text-muted">평가금액</span>
            <SignedPct value={agg.return_pct} className="text-xs" />
          </div>
          <div className="sensitive-num mt-1 text-2xl font-extrabold tracking-tight tabular-nums text-ink">
            {fmtKrw(agg.value_krw)}
          </div>
          <div className="mt-1 flex items-center gap-1.5 text-xs text-muted">
            <span>평가손익</span>
            <SignedAmount amount={agg.pnl_krw} className="text-xs" />
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2 border-t border-line pt-3">
            <div className="rounded-xl bg-canvas/70 px-3 py-2">
              <div className="text-[11px] font-semibold text-muted">매수원금</div>
              <div className="sensitive-num mt-0.5 text-sm font-extrabold tabular-nums text-ink">
                {fmtKrw(agg.cost_krw)}
              </div>
            </div>
            <div className="rounded-xl bg-canvas/70 px-3 py-2">
              <div className="text-[11px] font-semibold text-muted">평균매입가</div>
              <div className="sensitive-num mt-0.5 text-sm font-extrabold tabular-nums text-ink">
                {fmtUnitPrice(agg.avg, agg.ccy)}
                <span className="ml-0.5 text-[11px] font-semibold text-muted">
                  {agg.ccy}
                </span>
              </div>
            </div>
            <div className="rounded-xl bg-canvas/70 px-3 py-2">
              <div className="text-[11px] font-semibold text-muted">현재가</div>
              <div className="sensitive-num mt-0.5 text-sm font-extrabold tabular-nums text-ink">
                {fmtUnitPrice(agg.price, agg.ccy)}
                <span className="ml-0.5 text-[11px] font-semibold text-muted">
                  {agg.ccy}
                </span>
              </div>
            </div>
            <div className="rounded-xl bg-canvas/70 px-3 py-2">
              <div className="text-[11px] font-semibold text-muted">보유 수량</div>
              <div className="mt-0.5 text-sm font-extrabold tabular-nums text-ink">
                {agg.qty.toLocaleString("ko-KR")}주
              </div>
            </div>
          </div>
        </section>
      ) : null}

      {rows.length > 1 ? (
        <section className="overflow-hidden rounded-2xl border border-line bg-surface shadow-soft">
          <div className="border-b border-line px-4 py-3 text-sm font-extrabold">
            계좌별 ({rows.length})
          </div>
          {rows.map((r) => (
            <div
              key={r.account_id}
              className="flex justify-between border-b border-line px-4 py-3 last:border-b-0"
            >
              <div>
                <div className="text-sm font-extrabold">{r.institution}</div>
                <div className="text-xs text-muted tabular-nums">
                  {r.qty.toLocaleString("ko-KR")}주 · 평단{" "}
                  {fmtUnitPrice(r.avg, r.ccy)}
                </div>
              </div>
              <div className="text-right">
                <div className="sensitive-num text-sm font-extrabold tabular-nums">
                  {fmtKrw(r.value_krw)}
                </div>
                <SignedPct value={r.return_pct} className="text-[11px]" />
              </div>
            </div>
          ))}
        </section>
      ) : null}

      {snaps.length >= 2 ? (
        <NetWorthTrend snaps={snaps} title="평가액 추이" />
      ) : (
        <p className="text-xs text-muted">
          종목 평가액 추이 스냅샷이 아직 없습니다.
        </p>
      )}

      <section className="overflow-hidden rounded-2xl border border-line bg-surface shadow-soft">
        <div className="border-b border-line px-4 py-3 text-sm font-extrabold">
          매매 이력 ({histTrades.length})
        </div>
        {histTrades.map((t, i) => (
          <div
            key={i}
            className="flex justify-between gap-3 border-b border-line px-4 py-3 last:border-b-0"
          >
            <div>
              <div className="flex items-center gap-1.5">
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-extrabold ${
                    t.trade_type === "sell"
                      ? "bg-blue-500/10 text-down"
                      : "bg-rose-500/10 text-up"
                  }`}
                >
                  {t.trade_type === "sell" ? "매도" : "매수"}
                </span>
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
      </section>

      <section className="overflow-hidden rounded-2xl border border-line bg-surface shadow-soft">
        <div className="border-b border-line px-4 py-3 text-sm font-extrabold">
          배당 이력 ({histDividends.length})
        </div>
        {histDividends.map((d, i) => (
          <div
            key={i}
            className="flex justify-between border-b border-line px-4 py-3 last:border-b-0"
          >
            <div>
              <div className="text-sm font-extrabold tabular-nums">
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
      </section>
    </div>
  );
}
