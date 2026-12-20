import Link from "next/link";
import {
  computePortfolioHealth,
  type CashAccountLite,
  type HealthTone,
} from "@/lib/portfolio-health";
import { fmtCompactKrw, fmtKrw } from "@/lib/money";
import type {
  DepositRow,
  LiveHolding,
  NetWorth,
  OtherAssetRow,
} from "@/lib/portfolio";
import { Badge, Card, IconChevronRight, MoneyAmount } from "@/components/ui";

function badgeToneFor(tone: HealthTone): "brand" | "warn" | "up" | "neutral" {
  switch (tone) {
    case "good":
      return "brand";
    case "caution":
      return "warn";
    case "warn":
      return "up";
    default:
      return "neutral";
  }
}

function barFillClass(tone: HealthTone, index: number): string {
  if (index === 0) {
    if (tone === "warn") return "bg-up";
    if (tone === "caution") return "bg-warn";
    return "bg-brand";
  }
  if (index === 1) return "bg-down";
  return "bg-muted";
}

export function PortfolioHealthCard({
  nw,
  live,
  cashAccounts,
  deposits,
  otherAssets,
  usdkrw,
  holdingQuery,
}: {
  nw: NetWorth;
  live: LiveHolding[];
  cashAccounts: CashAccountLite[];
  deposits: DepositRow[];
  otherAssets: OtherAssetRow[];
  usdkrw: number | null;
  holdingQuery?: string;
}) {
  const health = computePortfolioHealth({
    nw,
    live,
    cashAccounts,
    deposits,
    otherAssets,
    usdkrw,
  });

  if (health.grossKrw <= 0) {
    return null;
  }

  const { concentration: conc, currency: fx, liquidity: liq } = health;
  const holdingsHref = holdingQuery ? `/holdings?${holdingQuery}` : "/holdings";

  const liqSegments = [
    {
      key: "cash",
      label: "즉시 현금",
      sub: "예수금·입출금·CMA",
      value: liq.immediateCashKrw,
      pct: liq.immediateCashPct,
      color: "var(--chart-cash)",
    },
    {
      key: "marketable",
      label: "환금 가능",
      sub: "주식·예적금",
      value: liq.marketableKrw,
      pct: liq.marketablePct,
      color: "var(--chart-invest)",
    },
    {
      key: "locked",
      label: "장기 묶임",
      sub: "부동산·연금·청약",
      value: liq.lockedKrw,
      pct: liq.lockedPct,
      color: "var(--chart-other)",
    },
  ];

  return (
    <Card padding="lg" className="space-y-4">
      <div>
        <h2 className="text-[15px] font-extrabold tracking-tight text-ink">
          포트폴리오 건강검진
        </h2>
        <p className="mt-0.5 text-[11px] text-muted">
          쏠림 · 환율 노출 · 유동성 3가지 핵심 리스크 점검
        </p>
      </div>

      {/* 1. Concentration (쏠림 진단) */}
      <div className="space-y-2.5 border-t border-line pt-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-extrabold text-ink">종목 집중도 (쏠림)</span>
          <Badge tone={badgeToneFor(conc.tone)}>{conc.badge}</Badge>
        </div>
        <p className="text-xs text-muted tabular-nums">{conc.summary}</p>

        {conc.topHoldings.length > 0 ? (
          <div className="space-y-2 pt-0.5">
            {conc.topHoldings.map((h, idx) => {
              const href = holdingQuery
                ? `/holdings/${encodeURIComponent(h.ticker)}?${holdingQuery}`
                : `/holdings/${encodeURIComponent(h.ticker)}`;
              return (
                <Link
                  key={h.ticker}
                  href={href}
                  prefetch
                  className="-mx-2 block rounded-xl px-2 py-1.5 press-row"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-surface-subtle text-[10px] font-extrabold text-muted tabular-nums">
                        {idx + 1}
                      </span>
                      <span className="truncate font-extrabold text-ink">
                        {h.name}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-baseline gap-2 tabular-nums">
                      <span className="font-extrabold text-ink">
                        {h.pctOfInvest.toFixed(1)}%
                      </span>
                      <MoneyAmount
                        amount={h.valueKrw}
                        tone="muted"
                        className="text-[11px]"
                      />
                    </div>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle">
                    <div
                      className={`h-full rounded-full ${barFillClass(conc.tone, idx)}`}
                      style={{
                        width: `${Math.min(100, Math.max(h.pctOfInvest, 2))}%`,
                      }}
                    />
                  </div>
                </Link>
              );
            })}

            {conc.holdingCount > 3 ? (
              <div className="flex justify-end pt-0.5">
                <Link
                  href={holdingsHref}
                  prefetch
                  className="inline-flex items-center gap-0.5 text-[11px] font-bold text-brand hover:underline"
                >
                  <span>전체 {conc.holdingCount}종목 비중 보기</span>
                  <IconChevronRight size={12} />
                </Link>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* 2. Currency / FX Sensitivity (원화 vs 달러) */}
      <div className="space-y-2.5 border-t border-line pt-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-extrabold text-ink">원화 · 달러 비중</span>
          <Badge tone={badgeToneFor(fx.tone)}>{fx.badge}</Badge>
        </div>

        <div
          className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-surface-subtle"
          role="img"
          aria-label={`원화 ${fx.krwPct.toFixed(0)}%, 달러 ${fx.usdPct.toFixed(0)}%`}
        >
          {fx.krwPct > 0 ? (
            <div
              style={{
                width: `${Math.max(fx.krwPct, 2)}%`,
                background: "var(--chart-deposit)",
              }}
              className="h-full first:rounded-l-full last:rounded-r-full"
            />
          ) : null}
          {fx.usdPct > 0 ? (
            <div
              style={{
                width: `${Math.max(fx.usdPct, 2)}%`,
                background: "var(--chart-invest)",
              }}
              className="h-full first:rounded-l-full last:rounded-r-full"
            />
          ) : null}
        </div>

        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-xl bg-surface-subtle px-3 py-2">
            <div className="flex items-center justify-between text-[11px] font-bold text-muted">
              <span className="inline-flex items-center gap-1">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ background: "var(--chart-deposit)" }}
                  aria-hidden
                />
                <span>원화 (KRW)</span>
              </span>
              <span className="tabular-nums text-ink">{fx.krwPct.toFixed(0)}%</span>
            </div>
            <div className="mt-1">
              <MoneyAmount amount={fx.krwTotalKrw} className="text-xs" />
            </div>
          </div>

          <div className="rounded-xl bg-surface-subtle px-3 py-2">
            <div className="flex items-center justify-between text-[11px] font-bold text-muted">
              <span className="inline-flex items-center gap-1">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ background: "var(--chart-invest)" }}
                  aria-hidden
                />
                <span>달러 (USD)</span>
              </span>
              <span className="tabular-nums text-ink">{fx.usdPct.toFixed(0)}%</span>
            </div>
            <div className="mt-1">
              <MoneyAmount amount={fx.usdTotalKrw} className="text-xs" />
            </div>
          </div>
        </div>

        {fx.fxDelta100Krw !== null && fx.usdkrw ? (
          <div className="flex items-center justify-between gap-2 rounded-xl bg-brand-soft/60 px-3 py-2 text-[11px]">
            <span className="font-semibold text-muted">
              환율 ±100원 변동 시 순자산 영향
            </span>
            <span className="sensitive-num shrink-0 font-extrabold tabular-nums text-brand-dark">
              ±{fmtCompactKrw(fx.fxDelta100Krw)}원
            </span>
          </div>
        ) : (
          <p className="text-xs text-muted">{fx.summary}</p>
        )}
      </div>

      {/* 3. Liquidity (자산 유동성) */}
      <div className="space-y-2.5 border-t border-line pt-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-extrabold text-ink">자산 유동성</span>
          <Badge tone={badgeToneFor(liq.tone)}>{liq.badge}</Badge>
        </div>
        <p className="text-xs text-muted tabular-nums">{liq.summary}</p>

        <div
          className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-surface-subtle"
          role="img"
          aria-label={liqSegments
            .filter((s) => s.value > 0)
            .map((s) => `${s.label} ${s.pct.toFixed(0)}%`)
            .join(", ")}
        >
          {liqSegments
            .filter((s) => s.value > 0)
            .map((s) => (
              <div
                key={s.key}
                style={{
                  width: `${Math.max(s.pct, 2)}%`,
                  background: s.color,
                }}
                className="h-full first:rounded-l-full last:rounded-r-full"
              />
            ))}
        </div>

        <div className="grid grid-cols-3 gap-2">
          {liqSegments.map((s) => (
            <div key={s.key} className="rounded-xl bg-surface-subtle px-2.5 py-2">
              <div className="flex items-center gap-1 text-[10px] font-bold text-muted">
                <span
                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ background: s.color }}
                  aria-hidden
                />
                <span className="truncate">{s.label}</span>
              </div>
              <div className="mt-1 text-xs font-extrabold tabular-nums text-ink">
                {s.pct.toFixed(0)}%
              </div>
              <div
                className="sensitive-num mt-0.5 truncate text-[10px] font-semibold tabular-nums text-muted"
                title={fmtKrw(s.value)}
              >
                {fmtCompactKrw(s.value)}원
              </div>
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
}
