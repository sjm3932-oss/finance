import Link from "next/link";
import { AccountForms } from "@/components/record/AccountForms";
import { WealthForms } from "@/components/record/WealthForms";
import { FlowForms } from "@/components/record/FlowForms";
import { DepositForms } from "@/components/record/DepositForms";
import { DebtForms } from "@/components/record/DebtForms";
import { TossSyncPanel } from "@/components/TossSyncPanel";
import { HankookSyncPanel } from "@/components/HankookSyncPanel";
import { loadPortfolioSnapshot } from "@/lib/data";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const TABS = [
  { id: "toss", label: "토스 동기화" },
  { id: "hankook", label: "한투 동기화" },
  { id: "account", label: "계좌" },
  { id: "deposit", label: "예적금" },
  { id: "wealth", label: "부동산·기타" },
  { id: "flows", label: "매매·배당" },
  { id: "debt", label: "부채" },
] as const;

type TabId = (typeof TABS)[number]["id"];

async function loadDebtsFull() {
  const supabase = await createClient();
  try {
    const { data } = await supabase
      .from("debts")
      .select("id,lender,principal,interest_rate,debt_kind,due_date,ownership")
      .order("lender");
    return data || [];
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
  const { accounts, otherAssets, deposits } = snap;

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between gap-2">
        <p className="text-xs text-muted">
          자동 동기화 또는 수기 입력 · 캡처 인식은{" "}
          <Link href="/ocr" className="font-bold text-brand">
            OCR 등록 ›
          </Link>
        </p>
      </div>

      <div
        className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 no-scrollbar"
        role="tablist"
        aria-label="기록 항목"
      >
        {TABS.map((t) => {
          const active = tab === t.id;
          return (
            <Link
              key={t.id}
              href={`/record?tab=${t.id}`}
              role="tab"
              aria-selected={active}
              className={`shrink-0 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                active
                  ? "bg-brand text-white shadow-sm"
                  : "bg-surface text-muted ring-1 ring-line hover:text-ink"
              }`}
            >
              {t.label}
            </Link>
          );
        })}
      </div>

      {tab === "toss" ? <TossSyncPanel /> : null}
      {tab === "hankook" ? <HankookSyncPanel /> : null}
      {tab === "wealth" ? <WealthForms otherAssets={otherAssets} /> : null}
      {tab === "deposit" ? <DepositForms deposits={deposits} /> : null}
      {tab === "flows" ? <FlowForms accounts={accounts} /> : null}
      {tab === "debt" ? <DebtForms debts={debts} accounts={accounts} /> : null}
      {tab === "account" ? <AccountForms accounts={accounts} /> : null}
    </div>
  );
}
