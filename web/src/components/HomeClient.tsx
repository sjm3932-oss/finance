"use client";

import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { NetWorthHero } from "@/components/NetWorthHero";
import { NetWorthTrend } from "@/components/NetWorthTrend";
import { HoldingList } from "@/components/HoldingList";
import { PortfolioFilters, type FilterValue } from "@/components/PortfolioFilters";
import { MonthlySummaryCard } from "@/components/MonthlySummaryCard";
import { AlertBanners } from "@/components/AlertBanners";
import { SignedAmount } from "@/components/SignedValue";
import { fmtKrw } from "@/lib/money";
import type { YtdRealizedEntry } from "@/lib/data";
import {
  OWNERSHIP_KO,
  accountIdsForInstitution,
  aggregateByTicker,
  computeNetWorth,
  filterLiveByAccountAndOwnership,
  filterQuery,
  monthlySummaryStats,
  type AccountRow,
  type DailySnap,
  type DebtRow,
  type DepositRow,
  type LiveHolding,
  type OtherAssetRow,
  type WealthAlert,
} from "@/lib/portfolio";

const OWNER_BAR_META = [
  { key: "joint", label: OWNERSHIP_KO.joint, color: "#03c75a" },
  { key: "mine", label: OWNERSHIP_KO.mine, color: "#3b82f6" },
  { key: "spouse", label: OWNERSHIP_KO.spouse, color: "#f59e0b" },
] as const;

export function HomeClient({
  initialFilters,
  accounts,
  liveAll,
  debtsAll,
  otherAssetsAll,
  depositsAll,
  usdkrw,
  snaps,
  latestSnap,
  alerts,
  realizedYtd,
  monthIso,
}: {
  initialFilters: FilterValue;
  accounts: AccountRow[];
  liveAll: LiveHolding[];
  debtsAll: DebtRow[];
  otherAssetsAll: OtherAssetRow[];
  depositsAll: DepositRow[];
  usdkrw: number | null;
  snaps: DailySnap[];
  latestSnap: DailySnap | null;
  alerts: WealthAlert[];
  realizedYtd: YtdRealizedEntry[];
  monthIso: string;
}) {
  const [filters, setFilters] = useState<FilterValue>(initialFilters);

  const ownership =
    filters.own && ["joint", "mine", "spouse"].includes(filters.own)
      ? filters.own
      : null;
  const institution =
    filters.inst && filters.inst !== "전체" ? filters.inst : null;
  const sub = filters.sub && filters.sub !== "전체" ? filters.sub : null;

  const computed = useMemo(() => {
    const accountIds = accountIdsForInstitution(accounts, institution, sub);

    const totalDebt = debtsAll
      .filter((d) => !ownership || (d.ownership || "joint") === ownership)
      .reduce((s, d) => s + Number(d.principal || 0), 0);

    const nw = computeNetWorth({
      live: liveAll,
      accounts,
      otherAssets: otherAssetsAll,
      deposits: depositsAll,
      totalDebt,
      usdkrw,
      accountIds,
      ownership,
    });

    const live = filterLiveByAccountAndOwnership(
      liveAll,
      accounts,
      accountIds,
      ownership
    );
    const byTicker = aggregateByTicker(live).sort(
      (a, b) => (b.value_krw || 0) - (a.value_krw || 0)
    );

    const investCost = live.reduce((s, r) => s + (r.cost_krw || 0), 0);
    const returnPct =
      investCost > 0 ? ((nw.invest - investCost) / investCost) * 100 : null;
    const unrealized = live.reduce(
      (s, r) => s + ((r.value_krw || 0) - (r.cost_krw || 0)),
      0
    );

    const allowedAccountSet = (() => {
      if (accountIds) return new Set(accountIds);
      if (ownership) {
        return new Set(
          accounts
            .filter((a) => (a.ownership || "joint") === ownership)
            .map((a) => a.id)
        );
      }
      return null;
    })();

    const scopedRealized = realizedYtd.filter((r) => {
      if (r.pnl_kind === "interest_expense") return false;
      if (allowedAccountSet) {
        return !!r.account_id && allowedAccountSet.has(r.account_id);
      }
      return true;
    });

    const ytdRealized = scopedRealized.reduce((s, r) => s + r.pnl_krw, 0);
    const monthRows = scopedRealized.filter((r) => r.event_date >= monthIso);
    const realizedMonth = monthRows.length
      ? monthRows.reduce((s, r) => s + r.pnl_krw, 0)
      : null;

    const monthly = monthlySummaryStats({
      liveNet: nw.net,
      snaps,
      realizedMonth,
    });

    return {
      nw,
      live,
      byTicker,
      returnPct,
      unrealized,
      ytdRealized,
      monthly,
    };
  }, [
    accounts,
    debtsAll,
    depositsAll,
    institution,
    liveAll,
    monthIso,
    otherAssetsAll,
    ownership,
    realizedYtd,
    snaps,
    sub,
    usdkrw,
  ]);

  const ownerSplit = useMemo(() => {
    const items = OWNER_BAR_META.map((m) => {
      const debt = debtsAll
        .filter((d) => (d.ownership || "joint") === m.key)
        .reduce((s, d) => s + Number(d.principal || 0), 0);
      const nw = computeNetWorth({
        live: liveAll,
        accounts,
        otherAssets: otherAssetsAll,
        deposits: depositsAll,
        totalDebt: debt,
        usdkrw,
        ownership: m.key,
      });
      return { ...m, net: nw.net, gross: nw.gross };
    }).filter((x) => x.gross > 0 || x.net !== 0);
    const totalGross = items.reduce((s, x) => s + Math.max(x.gross, 0), 0);
    return { items, totalGross };
  }, [accounts, debtsAll, depositsAll, liveAll, otherAssetsAll, usdkrw]);

  const isHouseholdView = !ownership && !institution;
  const queryStr = filterQuery({
    own: ownership,
    inst: institution,
    sub,
  });

  return (
    <div className="space-y-4">
      <Suspense fallback={null}>
        <PortfolioFilters
          accounts={accounts}
          value={filters}
          onChange={setFilters}
        />
      </Suspense>

      <AlertBanners alerts={alerts} />

      <NetWorthHero
        nw={computed.nw}
        returnPct={computed.returnPct}
        monthChange={isHouseholdView ? computed.monthly.nw_change : null}
        monthChangePct={isHouseholdView ? computed.monthly.nw_change_pct : null}
      />

      <div className="grid grid-cols-2 gap-2.5">
        <Link
          href={queryStr ? `/pnl?${queryStr}` : "/pnl"}
          prefetch
          className="rounded-2xl border border-line bg-surface px-3.5 py-3 shadow-soft transition active:scale-[0.98]"
        >
          <div className="flex items-center justify-between text-[11px] font-semibold text-muted">
            <span>미실현 손익</span>
            <span aria-hidden className="opacity-60">
              ›
            </span>
          </div>
          <div className="mt-1">
            <SignedAmount amount={computed.unrealized} className="text-[15px]" />
          </div>
        </Link>
        <Link
          href={
            queryStr ? `/pnl?tab=realized&${queryStr}` : "/pnl?tab=realized"
          }
          prefetch
          className="rounded-2xl border border-line bg-surface px-3.5 py-3 shadow-soft transition active:scale-[0.98]"
        >
          <div className="flex items-center justify-between text-[11px] font-semibold text-muted">
            <span>실현 손익 YTD</span>
            <span aria-hidden className="opacity-60">
              ›
            </span>
          </div>
          <div className="mt-1">
            <SignedAmount amount={computed.ytdRealized} className="text-[15px]" />
          </div>
        </Link>
      </div>

      {isHouseholdView && snaps.length >= 2 ? (
        <NetWorthTrend snaps={snaps} title="순자산 추이" />
      ) : null}

      {isHouseholdView && ownerSplit.items.length > 1 && ownerSplit.totalGross > 0 ? (
        <section className="rounded-2xl border border-line bg-surface p-4 shadow-soft">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-sm font-extrabold tracking-tight">
              정명 · 지수 · 공동 현황
            </h2>
            <span className="text-[11px] text-muted">탭하여 필터</span>
          </div>
          <div className="mt-2.5 flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-canvas">
            {ownerSplit.items.map((it) => {
              const pct = (Math.max(it.gross, 0) / ownerSplit.totalGross) * 100;
              return (
                <div
                  key={it.key}
                  style={{ width: `${Math.max(pct, 2)}%`, background: it.color }}
                  className="h-full first:rounded-l-full last:rounded-r-full"
                />
              );
            })}
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2">
            {ownerSplit.items.map((it) => {
              const pct = (Math.max(it.gross, 0) / ownerSplit.totalGross) * 100;
              return (
                <button
                  key={it.key}
                  type="button"
                  onClick={() =>
                    setFilters({ own: it.key, inst: "전체", sub: "전체" })
                  }
                  className="rounded-xl bg-canvas/70 px-2.5 py-2 text-left transition active:scale-[0.97] hover:bg-canvas"
                >
                  <div className="flex items-center gap-1 text-[11px] font-bold text-muted">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ background: it.color }}
                    />
                    <span>{it.label}</span>
                    <span className="ml-auto tabular-nums">
                      {pct.toFixed(0)}%
                    </span>
                  </div>
                  <div className="sensitive-num mt-1 truncate text-xs font-extrabold tabular-nums text-ink">
                    {fmtKrw(it.net)}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      <MonthlySummaryCard monthly={computed.monthly} />

      <section className="space-y-2.5">
        <div className="flex items-end justify-between">
          <div>
            <h2 className="text-base font-extrabold tracking-tight">
              보유 미리보기
            </h2>
            <p className="text-[11px] text-muted">
              평가액 상위 {Math.min(computed.byTicker.length, 6)}개 / 총{" "}
              {computed.byTicker.length}종목
            </p>
          </div>
          <Link
            href={queryStr ? `/holdings?${queryStr}` : "/holdings"}
            prefetch
            className="text-sm font-bold text-brand"
          >
            전체 보기 ›
          </Link>
        </div>
        <HoldingList
          items={computed.byTicker.slice(0, 6)}
          totalValueKrw={computed.nw.invest}
          linkable
          query={queryStr}
        />
      </section>

      <section className="rounded-2xl border border-line bg-surface p-4 shadow-soft">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-sm font-extrabold tracking-tight">빠른 실행</h2>
          {latestSnap?.snapshot_date ? (
            <span className="text-[11px] text-muted tabular-nums">
              스냅샷 {String(latestSnap.snapshot_date).slice(0, 10)}
            </span>
          ) : null}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {[
            { href: "/record?tab=toss", title: "토스 동기화", sub: "보유·예수금 연동" },
            { href: "/record?tab=hankook", title: "한투 동기화", sub: "API 즉시 반영" },
            { href: "/ocr", title: "스크린샷 OCR", sub: "캡처로 자동 입력" },
            { href: "/more/net-worth", title: "순자산 상세", sub: "배분·예적금·기타" },
          ].map((item) => (
            <Link
              key={item.href}
              href={item.href}
              prefetch
              className="rounded-xl bg-canvas/80 px-3 py-2.5 transition active:scale-[0.98] hover:bg-canvas"
            >
              <div className="text-xs font-extrabold text-ink">{item.title}</div>
              <div className="mt-0.5 text-[11px] text-muted">{item.sub}</div>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
