import { CalendarClient } from "@/components/CalendarClient";
import { PageIntro } from "@/components/ui";
import { loadPortfolioSnapshot } from "@/lib/data";
import { loadCalendarSupport } from "@/lib/data-insights";
import { todayKst } from "@/lib/dates";

export const dynamic = "force-dynamic";

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ own?: string; view?: string; date?: string }>;
}) {
  const sp = await searchParams;
  const [snap, support] = await Promise.all([
    loadPortfolioSnapshot(
      {},
      { includeSnaps: false, includeAlerts: false, includeRealized: false }
    ),
    loadCalendarSupport({ includeTrades: true, debtTxMonthsBack: 14 }),
  ]);

  return (
    <div className="space-y-4">
      <PageIntro
        breadcrumb={{ label: "더보기", href: "/more", current: "자산 캘린더" }}
        subtitle="대출 원클릭 납부, 적금·만기, 세금(재산세 등) 반복 일정을 한곳에서 관리합니다."
      />
      <CalendarClient
        input={{
          accounts: snap.accounts,
          liveAll: snap.liveAll,
          debts: snap.debtsAll,
          debtTxs: support.debtTxs,
          deposits: snap.depositsAll,
          dividends: support.dividends,
          schedules: support.schedules,
          trades: support.trades,
          usdkrw: snap.usdkrw,
          todayIso: todayKst(),
        }}
        initialOwner={sp.own}
        initialView={sp.view === "upcoming" ? "upcoming" : "month"}
        initialDate={sp.date}
      />
    </div>
  );
}
