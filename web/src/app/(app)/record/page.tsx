import { AccountForms } from "@/components/record/AccountForms";
import { WealthForms } from "@/components/record/WealthForms";
import { FlowForms } from "@/components/record/FlowForms";
import { DepositForms } from "@/components/record/DepositForms";
import { DebtForms } from "@/components/record/DebtForms";
import { TossSyncPanel } from "@/components/TossSyncPanel";
import { HankookSyncPanel } from "@/components/HankookSyncPanel";
import { PageIntro, SegmentedNav } from "@/components/ui";
import { loadPortfolioSnapshot } from "@/lib/data";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const TABS = [
  { id: "toss", label: "토스 동기화" },
  { id: "hankook", label: "한투 동기화" },
  { id: "account", label: "계좌" },
  { id: "deposit", label: "예적금" },
  { id: "wealth", label: "부동산·기타" },
  { id: "flows", label: "매매·배당·이자" },
  { id: "debt", label: "부채" },
] as const;

type TabId = (typeof TABS)[number]["id"];

async function loadDebtsFull() {
  const supabase = await createClient();
  try {
    const { data, error } = await supabase
      .from("debts")
      .select(
        "id,lender,principal,original_principal,interest_rate,debt_kind,due_date,ownership,account_id,memo,repayment_method,rate_type,payment_day,monthly_payment,start_date,account_number"
      )
      .order("principal", { ascending: false });
    if (!error && data) return data;
    const legacy = await supabase
      .from("debts")
      .select("id,lender,principal,original_principal,interest_rate,debt_kind,due_date,ownership,account_id,memo")
      .order("principal", { ascending: false });
    return legacy.data || [];
  } catch {
    return [];
  }
}

export default async function RecordPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const sp = await searchParams;
  const tab = (TABS.some((t) => t.id === sp.tab) ? sp.tab : "account") as TabId;

  const [snap, debts] = await Promise.all([
    loadPortfolioSnapshot(
      {},
      { includeSnaps: false, includeAlerts: false, includeRealized: false }
    ),
    tab === "debt" ? loadDebtsFull() : Promise.resolve([]),
  ]);
  const { accounts, otherAssets, depositsAll } = snap;

  return (
    <div className="space-y-4">
      <PageIntro
        subtitle="자동 동기화 또는 수기 입력으로 자산을 최신 상태로 유지합니다."
        action={{ label: "OCR 등록", href: "/ocr", tone: "subtle" }}
      />

      <SegmentedNav
        label="기록 항목"
        scrollable
        items={TABS.map((t) => ({
          id: t.id,
          label: t.label,
          href: `/record?tab=${t.id}`,
          active: tab === t.id,
        }))}
      />

      {tab === "toss" ? <TossSyncPanel /> : null}
      {tab === "hankook" ? <HankookSyncPanel /> : null}
      {tab === "wealth" ? <WealthForms otherAssets={otherAssets} /> : null}
      {tab === "deposit" ? <DepositForms deposits={depositsAll} /> : null}
      {tab === "flows" ? <FlowForms accounts={accounts} /> : null}
      {tab === "debt" ? <DebtForms debts={debts} accounts={accounts} /> : null}
      {tab === "account" ? <AccountForms accounts={accounts} /> : null}
    </div>
  );
}
