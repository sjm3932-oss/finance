import { Suspense } from "react";
import Link from "next/link";
import { NetWorthHero } from "@/components/NetWorthHero";
import { PortfolioHealthCard } from "@/components/PortfolioHealthCard";
import { PortfolioFilters } from "@/components/PortfolioFilters";
import { CashAccountsPanel } from "@/components/CashAccountsPanel";
import { DepositsPanel } from "@/components/DepositsPanel";
import { OtherAssetsPanel } from "@/components/OtherAssetsPanel";
import {
  IconChevronRight,
  MoneyAmount,
  PageIntro,
  SectionHeader,
} from "@/components/ui";
import { loadPortfolioSnapshot } from "@/lib/data";
import { filterQuery } from "@/lib/portfolio";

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
    depositsAll,
    usdkrw,
  } = await loadPortfolioSnapshot(
    {
      ownership: sp.own,
      institution: sp.inst,
      sub: sp.sub,
    },
    { includeSnaps: false, includeAlerts: false, includeRealized: false }
  );
  const holdingQuery = filterQuery(sp);

  return (
    <div className="space-y-4">
      <PageIntro subtitle="투자 · 현금(증권 예수금) · 예적금 · 기타 · 부채 상세" />

      <Suspense fallback={null}>
        <PortfolioFilters accounts={accounts} deposits={depositsAll} />
      </Suspense>

      <NetWorthHero nw={nw} returnPct={returnPct} />

      <PortfolioHealthCard
        nw={nw}
        live={live}
        cashAccounts={cashAccounts}
        deposits={deposits}
        otherAssets={otherAssets}
        usdkrw={usdkrw}
        holdingQuery={holdingQuery}
      />

      <section className="space-y-2.5">
        <SectionHeader
          title="현금 · 증권 예수금"
          subtitle="토스·한투 동기화로 채워집니다. 수기 입력은 없습니다."
        />
        <CashAccountsPanel rows={cashAccounts} />
      </section>

      <section className="space-y-2.5">
        <SectionHeader
          title="예적금"
          action={{ label: "전체 보기", href: "/more/deposits" }}
        />
        <DepositsPanel rows={deposits} />
      </section>

      <section className="space-y-2.5">
        <SectionHeader
          title="기타자산"
          action={{ label: "전체 보기", href: "/more/other-assets" }}
        />
        <OtherAssetsPanel rows={otherAssets} showBreakdown={false} />
      </section>

      <section className="space-y-2.5">
        <SectionHeader
          title="부채"
          action={{ label: "전체 보기", href: "/more/debts" }}
        />
        <Link
          href="/more/debts"
          prefetch
          className="flex items-center justify-between rounded-2xl border border-line bg-surface px-4 py-3.5 shadow-soft press-card"
        >
          <div>
            <div className="text-xs font-semibold text-muted">총 부채 잔금</div>
            <div className="mt-0.5">
              <MoneyAmount
                amount={nw.debt}
                tone={nw.debt > 0 ? "down" : "ink"}
                className="text-base"
              />
            </div>
          </div>
          <span className="inline-flex items-center gap-0.5 text-xs font-bold text-brand">
            상세 보기
            <IconChevronRight size={13} />
          </span>
        </Link>
      </section>
    </div>
  );
}
