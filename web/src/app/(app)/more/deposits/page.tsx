import { Suspense } from "react";
import { PortfolioFilters } from "@/components/PortfolioFilters";
import { DepositsPanel } from "@/components/DepositsPanel";
import { PageIntro } from "@/components/ui";
import { loadPortfolioSnapshot } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function DepositsPage({
  searchParams,
}: {
  searchParams: Promise<{ own?: string; inst?: string; sub?: string }>;
}) {
  const sp = await searchParams;
  const { deposits, depositsAll, accounts } = await loadPortfolioSnapshot(
    {
      ownership: sp.own,
      institution: sp.inst,
      sub: sp.sub,
    },
    { includeSnaps: false, includeAlerts: false, includeRealized: false }
  );

  return (
    <div className="space-y-4">
      <PageIntro
        breadcrumb={{ label: "순자산", href: "/more/net-worth", current: "예적금" }}
        subtitle="적금·청약은 월 납입액으로 오늘 잔액을 자동 계산합니다."
        action={{ label: "기록·편집", href: "/record?tab=deposit", tone: "subtle" }}
      />

      <Suspense fallback={null}>
        <PortfolioFilters accounts={accounts} deposits={depositsAll} />
      </Suspense>

      <DepositsPanel rows={deposits} />
    </div>
  );
}
