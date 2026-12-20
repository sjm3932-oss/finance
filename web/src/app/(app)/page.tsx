import { HomeClient } from "@/components/HomeClient";
import { loadPortfolioSnapshot } from "@/lib/data";
import { loadCalendarSupport } from "@/lib/data-insights";
import { monthStartKst, todayKst } from "@/lib/dates";

export const dynamic = "force-dynamic";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ own?: string; inst?: string; sub?: string }>;
}) {
  const sp = await searchParams;
  const [snap, calSupport] = await Promise.all([
    loadPortfolioSnapshot(
      {
        ownership: sp.own,
        institution: sp.inst,
        sub: sp.sub,
      },
      { includeSnaps: true, includeAlerts: true, includeRealized: true }
    ),
    loadCalendarSupport({ includeTrades: false, debtTxMonthsBack: 2 }),
  ]);

  return (
    <HomeClient
      initialFilters={{
        own: sp.own || "전체",
        inst: sp.inst || "전체",
        sub: sp.sub || "전체",
      }}
      accounts={snap.accounts}
      liveAll={snap.liveAll}
      debtsAll={snap.debtsAll}
      otherAssetsAll={snap.otherAssetsAll}
      depositsAll={snap.depositsAll}
      dividendsAll={calSupport.dividends}
      debtTxsAll={calSupport.debtTxs}
      schedulesAll={calSupport.schedules}
      usdkrw={snap.usdkrw}
      snaps={snap.snaps}
      latestSnap={snap.latestSnap}
      alerts={snap.alerts}
      realizedYtd={snap.realizedYtd}
      monthIso={monthStartKst()}
      todayIso={todayKst()}
    />
  );
}
