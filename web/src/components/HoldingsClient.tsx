"use client";

import { Suspense, useMemo, useState } from "react";
import { HoldingList } from "@/components/HoldingList";
import { HoldingsAdvisorCard } from "@/components/HoldingsAdvisorCard";
import { PortfolioFilters, type FilterValue } from "@/components/PortfolioFilters";
import { SignedAmount, SignedPct } from "@/components/SignedValue";
import { Card, IconSearch, MoneyAmount, filterChipClass } from "@/components/ui";
import {
  OWNERSHIP_KO,
  accountIdsForInstitution,
  aggregateByTicker,
  filterLiveByAccountAndOwnership,
  filterQuery,
  type AccountRow,
  type LiveHolding,
} from "@/lib/portfolio";

type SortKey = "value" | "return" | "pnl";

export function HoldingsClient({
  initialFilters,
  accounts,
  liveAll,
}: {
  initialFilters: FilterValue;
  accounts: AccountRow[];
  liveAll: LiveHolding[];
}) {
  const [filters, setFilters] = useState<FilterValue>(initialFilters);
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<SortKey>("value");
  const [metricMode, setMetricMode] = useState<"pct" | "pnl">("pct");

  const ownership =
    filters.own && ["mine", "spouse"].includes(filters.own)
      ? filters.own
      : null;
  const institution =
    filters.inst && filters.inst !== "전체" ? filters.inst : null;
  const sub = filters.sub && filters.sub !== "전체" ? filters.sub : null;

  const { scopedLive, items, totalValue, totalPnl, returnPct, totalCount } = useMemo(() => {
    const accountIds = accountIdsForInstitution(accounts, institution, sub);
    const live = filterLiveByAccountAndOwnership(
      liveAll,
      accounts,
      accountIds,
      ownership
    );
    const agg = aggregateByTicker(live);
    const val = agg.reduce((s, r) => s + (r.value_krw || 0), 0);
    const cost = agg.reduce((s, r) => s + (r.cost_krw || 0), 0);
    const pnl = val - cost;
    const ret = cost > 0 ? (pnl / cost) * 100 : null;

    const q = search.trim().toLowerCase();
    const filtered = q
      ? agg.filter(
          (r) =>
            r.name.toLowerCase().includes(q) ||
            r.ticker.toLowerCase().includes(q) ||
            r.institution.toLowerCase().includes(q)
        )
      : agg;

    const sorted = [...filtered].sort((a, b) => {
      if (sortBy === "return") {
        return (b.return_pct ?? -Infinity) - (a.return_pct ?? -Infinity);
      }
      if (sortBy === "pnl") {
        return (b.pnl_krw ?? 0) - (a.pnl_krw ?? 0);
      }
      return (b.value_krw ?? 0) - (a.value_krw ?? 0);
    });

    return {
      scopedLive: live,
      items: sorted,
      totalValue: val,
      totalPnl: pnl,
      returnPct: ret,
      totalCount: agg.length,
    };
  }, [accounts, institution, liveAll, ownership, search, sortBy, sub]);

  const scopeLabel = [
    ownership ? OWNERSHIP_KO[ownership] || ownership : null,
    institution || null,
  ]
    .filter(Boolean)
    .join(" · ") || "전체";

  const queryStr = filterQuery({
    own: ownership,
    inst: institution,
    sub,
  });

  return (
    <div className="space-y-4">
      <Card padding="lg">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-muted">
            투자자산 · {totalCount}종목
          </span>
          <span className="inline-flex items-center rounded-full bg-surface-subtle px-2.5 py-0.5 ring-1 ring-line">
            <SignedPct value={returnPct} className="text-[11px]" />
          </span>
        </div>
        <div className="mt-1.5 leading-tight">
          <MoneyAmount amount={totalValue} className="text-[28px]" />
        </div>
        <div className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold text-muted">
          <span>평가손익</span>
          <SignedAmount amount={totalPnl} className="text-xs" />
        </div>
      </Card>

      <Suspense fallback={null}>
        <PortfolioFilters
          accounts={accounts}
          value={filters}
          onChange={setFilters}
        />
      </Suspense>

      <HoldingsAdvisorCard
        live={scopedLive}
        accounts={accounts}
        scopeLabel={scopeLabel}
      />

      <div className="space-y-2.5">
        <div className="relative">
          <IconSearch
            size={16}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="종목명 · 티커 · 증권사 검색"
            aria-label="보유 종목 검색"
            className="min-h-10 w-full rounded-xl border border-line bg-surface pl-9 pr-3 text-sm font-semibold text-ink placeholder:font-normal placeholder:text-muted focus:border-brand"
          />
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="flex gap-1.5">
            {(
              [
                ["value", "평가액순"],
                ["return", "수익률순"],
                ["pnl", "손익금순"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setSortBy(k)}
                className={`rounded-full px-3 py-1.5 text-[11px] font-bold transition press-card ${filterChipClass(
                  sortBy === k
                )}`}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() =>
              setMetricMode((m) => (m === "pct" ? "pnl" : "pct"))
            }
            className="shrink-0 rounded-full bg-surface px-3 py-1.5 text-[11px] font-bold text-ink ring-1 ring-line press-card"
          >
            {metricMode === "pct" ? "수익률 % ⇄" : "손익금 ₩ ⇄"}
          </button>
        </div>
      </div>

      <HoldingList
        items={items}
        totalValueKrw={totalValue}
        linkable
        query={queryStr}
        metricMode={metricMode}
      />
    </div>
  );
}
