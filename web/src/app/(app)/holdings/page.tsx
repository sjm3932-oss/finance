import { HoldingsClient } from "@/components/HoldingsClient";
import { loadPortfolioSnapshot } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function HoldingsPage({
  searchParams,
}: {
  searchParams: Promise<{ own?: string; inst?: string; sub?: string }>;
}) {
  const sp = await searchParams;
  const { liveAll, accounts } = await loadPortfolioSnapshot(
    {
      ownership: sp.own,
      institution: sp.inst,
      sub: sp.sub,
    },
    { includeSnaps: false, includeAlerts: false, includeRealized: false }
  );

  return (
    <HoldingsClient
      initialFilters={{
        own: sp.own || "전체",
        inst: sp.inst || "전체",
        sub: sp.sub || "전체",
      }}
      accounts={accounts}
      liveAll={liveAll}
    />
  );
}
