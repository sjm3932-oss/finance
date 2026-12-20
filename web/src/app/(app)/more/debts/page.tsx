import { loadDebtDashboard } from "@/lib/data-insights";
import { DebtsDashboardClient } from "@/components/DebtsDashboardClient";
import { PageIntro } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function DebtsPage() {
  const data = await loadDebtDashboard(null);

  return (
    <div className="space-y-4">
      <PageIntro
        subtitle="잔금 · 가중평균 금리 · 원금 상환 진행률 · 상환 이력"
        action={{ label: "납부·관리", href: "/record?tab=debt" }}
      />
      <DebtsDashboardClient data={data} />
    </div>
  );
}
