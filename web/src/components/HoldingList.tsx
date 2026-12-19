"use client";

import { useState } from "react";
import Link from "next/link";
import { SignedAmount, SignedPct } from "@/components/SignedValue";
import { fmtKrw } from "@/lib/money";

export type HoldingListItem = {
  ticker: string;
  name: string;
  institution: string;
  value_krw: number | null;
  value: number | null;
  ccy: string;
  return_pct: number | null;
  pnl_krw?: number | null;
  qty: number;
};

function initials(name: string, ticker: string) {
  const src = (name || ticker || "?").trim();
  if (/^[A-Za-z.]+$/.test(src) && src.length <= 6) {
    return src.slice(0, 2).toUpperCase();
  }
  if (/^\d+$/.test(src) && src.length >= 2) return src.slice(-2);
  return Array.from(src)[0]?.toUpperCase() || "?";
}

export function HoldingList({
  items,
  totalValueKrw,
  linkable = false,
  query = "",
  metricMode: controlledMode,
}: {
  items: HoldingListItem[];
  /** When provided, displays each holding's portfolio weight %. */
  totalValueKrw?: number;
  linkable?: boolean;
  /** Preserve filters, e.g. `own=mine&inst=키움` */
  query?: string;
  metricMode?: "pct" | "pnl";
}) {
  const [internalMode, setInternalMode] = useState<"pct" | "pnl">("pct");
  const mode = controlledMode ?? internalMode;
  const hasPnl = items.some((it) => it.pnl_krw != null);

  if (!items.length) {
    return (
      <div className="rounded-2xl border border-dashed border-line bg-surface px-4 py-10 text-center text-sm text-muted">
        표시할 보유가 없습니다.{" "}
        <Link href="/record" className="font-semibold text-brand">
          더보기 → 기록하기
        </Link>
        에서 등록하세요.
      </div>
    );
  }

  const q = query ? `?${query}` : "";
  const denom =
    totalValueKrw && totalValueKrw > 0
      ? totalValueKrw
      : items.reduce((s, it) => s + (it.value_krw || 0), 0);

  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-soft">
      {!controlledMode && hasPnl ? (
        <div className="flex items-center justify-between border-b border-line bg-canvas/50 px-4 py-2 text-[11px] font-bold text-muted">
          <span>종목 ({items.length})</span>
          <button
            type="button"
            onClick={() => setInternalMode((m) => (m === "pct" ? "pnl" : "pct"))}
            className="inline-flex items-center gap-1 rounded-md bg-surface px-2 py-0.5 text-[11px] font-bold text-ink ring-1 ring-line transition active:scale-95"
          >
            {mode === "pct" ? "수익률 %" : "평가손익 ₩"}
            <span className="text-muted">⇄</span>
          </button>
        </div>
      ) : null}

      {items.map((it) => {
        const isUsd = String(it.ccy || "KRW").toUpperCase() === "USD";
        const weightPct =
          denom > 0 && it.value_krw != null && it.value_krw > 0
            ? (it.value_krw / denom) * 100
            : null;
        const valueLabel =
          it.value_krw != null
            ? fmtKrw(it.value_krw)
            : it.value != null
              ? isUsd
                ? `$${it.value.toLocaleString("en-US", {
                    maximumFractionDigits: 2,
                  })}`
                : fmtKrw(it.value)
              : "—";
        const inner = (
          <>
            <div
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-extrabold ${
                isUsd
                  ? "bg-blue-500/10 text-down dark:bg-blue-400/15"
                  : "bg-brand-soft text-brand-dark"
              }`}
            >
              {initials(it.name, it.ticker)}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-[15px] font-extrabold tracking-tight text-ink">
                  {it.name}
                </span>
                {weightPct != null && weightPct >= 0.5 ? (
                  <span className="shrink-0 rounded-md bg-canvas px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-muted">
                    {weightPct.toFixed(1)}%
                  </span>
                ) : null}
              </div>
              <div className="truncate text-xs text-muted">
                {it.ticker} · {it.institution}
                {it.qty && it.ticker !== "ISA-FUND"
                  ? ` · ${Number(it.qty).toLocaleString("ko-KR")}주`
                  : ""}
              </div>
            </div>
            <div className="shrink-0 text-right">
              <div className="sensitive-num text-[15px] font-extrabold tracking-tight tabular-nums text-ink">
                {valueLabel}
              </div>
              <div className="flex justify-end">
                {mode === "pnl" && it.pnl_krw != null ? (
                  <SignedAmount amount={it.pnl_krw} className="text-xs" />
                ) : (
                  <SignedPct value={it.return_pct} className="text-xs" />
                )}
              </div>
            </div>
          </>
        );
        const className =
          "flex items-center gap-3 border-b border-line px-4 py-3.5 last:border-b-0 touch-manipulation transition-colors active:bg-canvas";
        return linkable ? (
          <Link
            key={it.ticker}
            href={`/holdings/${encodeURIComponent(it.ticker)}${q}`}
            prefetch
            className={className}
          >
            {inner}
          </Link>
        ) : (
          <div key={it.ticker} className={className}>
            {inner}
          </div>
        );
      })}
    </div>
  );
}
