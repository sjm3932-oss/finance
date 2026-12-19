import { Suspense } from "react";
import Link from "next/link";
import { NetWorthHero } from "@/components/NetWorthHero";
import { AllocationTreemap } from "@/components/AllocationTreemap";
import { PortfolioFilters } from "@/components/PortfolioFilters";
import { CashAccountsPanel } from "@/components/CashAccountsPanel";
import { DepositsPanel } from "@/components/DepositsPanel";
import { OtherAssetsPanel } from "@/components/OtherAssetsPanel";
import { loadPortfolioSnapshot } from "@/lib/data";
import { fmtKrw } from "@/lib/money";

export const dynamic = "force-dynamic";

export default async function NetWorthPage({
  searchParams,
}: {
  searchParams: Promise<{ own?: string; inst?: string; sub?: string }>;
}) {
  const sp = await searchParams;
  const {
    nw,
    live,
    returnPct,
    accounts,
    cashAccounts,
    otherAssets,
    deposits,
  } = await loadPortfolioSnapshot(
    {
      ownership: sp.own,
      institution: sp.inst,
      sub: sp.sub,
    },
    { includeSnaps: false, includeAlerts: false, includeRealized: false }
  );

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight">순자산</h1>
        <p className="mt-1 text-sm text-muted">
          투자 · 현금(증권 예수금) · 예적금 · 기타 · 부채 상세
        </p>
      </div>

      <Suspense fallback={null}>
        <PortfolioFilters accounts={accounts} />
      </Suspense>

      <NetWorthHero nw={nw} returnPct={returnPct} />

      {live.length > 0 ? <AllocationTreemap live={live} /> : null}

      <section className="space-y-3">
        <h2 className="text-base font-extrabold tracking-tight">현금 · 증권 예수금</h2>
        <p className="-mt-1 text-xs text-muted">
          토스·한투 동기화로 채워집니다. 수기 입력은 없습니다.
        </p>
        <CashAccountsPanel rows={cashAccounts} />
      </section>

      <section className="space-y-3">
        <div className="flex items-end justify-between">
          <h2 className="text-base font-extrabold tracking-tight">예적금</h2>
          <Link
            href="/more/deposits"
            className="text-sm font-semibold text-brand"
          >
            전체
          </Link>
        </div>
        <DepositsPanel rows={deposits} />
      </section>

      <section className="space-y-3">
        <div className="flex items-end justify-between">
          <h2 className="text-base font-extrabold tracking-tight">기타자산</h2>
          <Link
            href="/more/other-assets"
            className="text-sm font-semibold text-brand"
          >
            전체
          </Link>
        </div>
        <OtherAssetsPanel rows={otherAssets} showBreakdown={false} />
      </section>

      <section className="space-y-3">
        <div className="flex items-end justify-between">
          <h2 className="text-base font-extrabold tracking-tight">부채</h2>
          <Link
            href="/more/debts"
            className="text-sm font-semibold text-brand"
          >
            전체
          </Link>
        </div>
        <Link
          href="/more/debts"
          className="flex items-center justify-between rounded-2xl border border-line bg-surface px-4 py-3.5 shadow-soft transition-transform active:scale-[0.99]"
        >
          <div>
            <div className="text-xs font-semibold text-muted">총 부채 잔금</div>
            <div className="mt-0.5 text-base font-extrabold tracking-tight">
              {fmtKrw(nw.debt)}
            </div>
          </div>
          <span className="text-xs font-semibold text-brand">상세 보기 →</span>
        </Link>
      </section>
    </div>
  );
}
