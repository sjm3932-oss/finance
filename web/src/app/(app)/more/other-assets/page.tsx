import { Suspense } from "react";
import { PortfolioFilters } from "@/components/PortfolioFilters";
import { OtherAssetsPanel } from "@/components/OtherAssetsPanel";
import { PageIntro } from "@/components/ui";
import { loadPortfolioSnapshot } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function OtherAssetsPage({
  searchParams,
}: {
  searchParams: Promise<{ own?: string; inst?: string; sub?: string }>;
}) {
  const sp = await searchParams;
  const { otherAssets, accounts } = await loadPortfolioSnapshot(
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
        breadcrumb={{ label: "순자산", href: "/more/net-worth", current: "기타자산" }}
        subtitle="부동산 · 연금 · 보험 · 매수가 대비 수익률"
        action={{ label: "기록·편집", href: "/record?tab=wealth", tone: "subtle" }}
      />

      <Suspense fallback={null}>
        <PortfolioFilters accounts={accounts} />
      </Suspense>

      <OtherAssetsPanel rows={otherAssets} />
    </div>
  );
}
