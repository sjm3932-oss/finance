"use client";

import { Suspense, useMemo, useState } from "react";
import { HoldingList } from "@/components/HoldingList";
import { PortfolioFilters, type FilterValue } from "@/components/PortfolioFilters";
import { SignedAmount, SignedPct } from "@/components/SignedValue";
import { fmtKrw } from "@/lib/money";
import {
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
    filters.own && ["joint", "mine", "spouse"].includes(filters.own)
      ? filters.own
      : null;
  const institution =
    filters.inst && filters.inst !== "전체" ? filters.inst : null;
  const sub = filters.sub && filters.sub !== "전체" ? filters.sub : null;

  const { items, totalValue, totalPnl, returnPct, totalCount } = useMemo(() => {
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
      items: sorted,
      totalValue: val,
      totalPnl: pnl,
      returnPct: ret,
      totalCount: agg.length,
    };
  }, [accounts, institution, liveAll, ownership, search, sortBy, sub]);

  const queryStr = filterQuery({
    own: ownership,
    inst: institution,
    sub,
  });

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-line bg-surface p-4 shadow-soft">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-xs font-bold text-muted">
            투자자산 · {totalCount}종목
          </span>
          <SignedPct value={returnPct} className="text-xs" />
        </div>
        <div className="sensitive-num mt-1 text-2xl font-extrabold tracking-tight tabular-nums text-ink">
          {fmtKrw(totalValue)}
        </div>
        <div className="mt-1 flex items-center gap-1.5 text-xs text-muted">
          <span>평가손익</span>
          <SignedAmount amount={totalPnl} className="text-xs" />
        </div>
      </div>

      <Suspense fallback={null}>
        <PortfolioFilters
          accounts={accounts}
          value={filters}
          onChange={setFilters}
        />
      </Suspense>

      <div className="space-y-2">
        <div className="relative">
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
          >
            <circle cx="11" cy="11" r="7" stroke="currentColor" strokeWidth="2" />
            <path
              d="m20 20-3.5-3.5"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="종목명 · 티커 · 증권사 검색"
            aria-label="보유 종목 검색"
            className="min-h-10 w-full rounded-xl border border-line bg-surface pl-9 pr-3 text-sm font-semibold text-ink placeholder:font-normal placeholder:text-muted outline-none focus:border-brand"
          />
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="flex gap-1">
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
                className={`rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition ${
                  sortBy === k
                    ? "bg-brand text-white"
                    : "bg-surface text-muted ring-1 ring-line hover:text-ink"
                }`}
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
            className="shrink-0 rounded-lg bg-surface px-2.5 py-1.5 text-[11px] font-bold text-ink ring-1 ring-line transition active:scale-95"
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
