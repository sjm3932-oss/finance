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
        subtitle="대출·적금 납입일, 만기 D-Day, 확정·예상 배당을 월별로 한눈에 확인합니다."
        action={{ label: "일정 관리", href: "/record?tab=deposit", tone: "subtle" }}
      />
      <CalendarClient
        input={{
          accounts: snap.accounts,
          liveAll: snap.liveAll,
          debts: snap.debtsAll,
          debtTxs: support.debtTxs,
          deposits: snap.depositsAll,
          dividends: support.dividends,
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
