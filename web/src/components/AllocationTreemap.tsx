"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { buildTreemapLeaves, returnColor, type TreemapLeaf } from "@/lib/insights";
import type { LiveHolding } from "@/lib/portfolio";
import { fmtPctArrow } from "@/lib/money";
import { SignedPct } from "@/components/SignedValue";
import {
  Card,
  IconChevronRight,
  MoneyAmount,
  filterChipClass,
} from "@/components/ui";

function layoutStrip(
  leaves: TreemapLeaf[],
  width: number,
  height: number
): Array<TreemapLeaf & { x: number; y: number; w: number; h: number }> {
  const out: Array<TreemapLeaf & { x: number; y: number; w: number; h: number }> =
    [];
  const topN = Math.min(4, leaves.length);
  const top = leaves.slice(0, topN);
  const bottom = leaves.slice(topN);
  const topSum = top.reduce((s, l) => s + l.value, 0) || 1;
  const topH = bottom.length ? height * 0.58 : height;
  let x = 0;
  for (const leaf of top) {
    const w = (leaf.value / topSum) * width;
    out.push({ ...leaf, x, y: 0, w: Math.max(w, 2), h: topH });
    x += w;
  }
  if (bottom.length) {
    const botSum = bottom.reduce((s, l) => s + l.value, 0) || 1;
    const botH = height - topH;
    x = 0;
    for (const leaf of bottom) {
      const w = (leaf.value / botSum) * width;
      out.push({ ...leaf, x, y: topH, w: Math.max(w, 2), h: botH });
      x += w;
    }
  }
  return out;
}

export function AllocationTreemap({ live }: { live: LiveHolding[] }) {
  const [mode, setMode] = useState<"ticker" | "region" | "account">("ticker");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const leaves = useMemo(() => buildTreemapLeaves(live, mode), [live, mode]);
  const totalValue = useMemo(
    () => leaves.reduce((s, l) => s + l.value, 0),
    [leaves]
  );
  const W = 360;
  const H = 210;
  const laid = useMemo(() => layoutStrip(leaves, W, H), [leaves]);

  const selected = useMemo(
    () => leaves.find((l) => l.id === selectedId) || null,
    [leaves, selectedId]
  );

  if (!leaves.length) {
    return (
      <Card>
        <h2 className="text-[15px] font-extrabold tracking-tight text-ink">
          자산 배분 트리맵
        </h2>
        <p className="mt-2 text-sm text-muted">표시할 보유가 없습니다.</p>
      </Card>
    );
  }

  return (
    <Card>
      <div className="flex items-end justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-extrabold tracking-tight text-ink">
            자산 배분 트리맵
          </h2>
          <p className="mt-0.5 text-[11px] text-muted">
            크기=평가액 · 색=수익률 · 블록 탭으로 상세
          </p>
        </div>
        <div className="flex gap-1">
          {(
            [
              ["ticker", "종목"],
              ["region", "국내/해외"],
              ["account", "계좌"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setMode(id);
                setSelectedId(null);
              }}
              className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition press-card ${filterChipClass(
                mode === id
              )}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="mt-3 w-full overflow-hidden rounded-xl"
        role="img"
        aria-label="자산 배분 트리맵"
      >
        {laid.map((n) => {
          const fill = returnColor(n.return_pct);
          const isSelected = selected?.id === n.id;
          const showLabel = n.w > 44 && n.h > 28;
          return (
            <g
              key={n.id}
              onClick={() => setSelectedId(isSelected ? null : n.id)}
              className="cursor-pointer"
            >
              <rect
                x={n.x + 1.5}
                y={n.y + 1.5}
                width={Math.max(n.w - 3, 0)}
                height={Math.max(n.h - 3, 0)}
                fill={fill}
                opacity={selected && !isSelected ? 0.55 : 0.88}
                stroke={isSelected ? "var(--ink)" : "transparent"}
                strokeWidth={isSelected ? 2 : 0}
                rx={6}
              />
              {showLabel ? (
                <text
                  x={n.x + 8}
                  y={n.y + 19}
                  fill="#fff"
                  fontSize="11"
                  fontWeight="700"
                >
                  {n.label.length > 8 ? n.label.slice(0, 8) : n.label}
                </text>
              ) : null}
              {showLabel && n.h > 44 ? (
                <text
                  x={n.x + 8}
                  y={n.y + 35}
                  fill="#fff"
                  fontSize="10"
                  fontWeight="600"
                  opacity={0.92}
                >
                  {fmtPctArrow(n.return_pct)}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>

      {selected ? (
        <div className="mt-2.5 flex items-center justify-between gap-3 rounded-xl bg-surface-subtle px-3 py-2.5">
          <div className="min-w-0">
            <div className="truncate text-sm font-extrabold text-ink">
              {selected.path.join(" · ")}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted tabular-nums">
              <MoneyAmount amount={selected.value} className="text-xs" />
              <span>
                비중{" "}
                {totalValue > 0
                  ? `${((selected.value / totalValue) * 100).toFixed(1)}%`
                  : "0%"}
              </span>
              <SignedPct value={selected.return_pct} className="text-xs" />
            </div>
          </div>
          <Link
            href={`/holdings/${encodeURIComponent(selected.ticker)}`}
            prefetch
            className="inline-flex shrink-0 items-center gap-0.5 rounded-xl bg-brand px-2.5 py-1.5 text-xs font-extrabold text-white press-card"
          >
            <span>상세</span>
            <IconChevronRight size={13} />
          </Link>
        </div>
      ) : (
        <p className="mt-2 text-[11px] text-muted tabular-nums">
          합계 <MoneyAmount amount={totalValue} className="text-[11px]" tone="muted" /> ·{" "}
          {leaves.length}개 항목
        </p>
      )}
    </Card>
  );
}
