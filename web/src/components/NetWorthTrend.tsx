"use client";

import { useId, useMemo, useState } from "react";
import { daysAgoKst } from "@/lib/dates";
import { fmtCompactKrw } from "@/lib/money";
import type { DailySnap } from "@/lib/portfolio";
import { DualLineChart } from "@/components/Charts";
import { SignedAmount } from "@/components/SignedValue";
import { Card, MoneyAmount, filterChipClass } from "@/components/ui";

export function NetWorthTrend({
  snaps,
  benchmark,
  title = "순자산 추이",
}: {
  snaps: DailySnap[];
  benchmark?: {
    portfolio: { date: string; value: number }[];
    index: { date: string; value: number }[];
    indexKey: string;
  } | null;
  title?: string;
}) {
  const gradId = useId();
  const [months, setMonths] = useState<number | null>(12);
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  const points = useMemo(() => {
    let list = snaps
      .filter((s) => s.net_assets != null && Number.isFinite(Number(s.net_assets)))
      .map((s) => ({
        date: String(s.snapshot_date).slice(0, 10),
        value: Number(s.net_assets),
      }));
    if (months) {
      const iso = daysAgoKst(Math.round(months * 30.4));
      list = list.filter((p) => p.date >= iso);
    }
    return list;
  }, [snaps, months]);

  if (points.length < 2) {
    return (
      <Card>
        <h2 className="text-[15px] font-extrabold tracking-tight text-ink">
          {title}
        </h2>
        {snaps.length >= 2 ? (
          <div className="mt-3 flex gap-1">
            {[3, 6, 12, 36].map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setMonths(m);
                  setActiveIdx(null);
                }}
                className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition press-card ${filterChipClass(
                  months === m
                )}`}
              >
                {m}M
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setMonths(null);
                setActiveIdx(null);
              }}
              className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition press-card ${filterChipClass(
                months === null
              )}`}
            >
              전체
            </button>
          </div>
        ) : null}
        <p className="mt-2 text-sm text-muted">
          {snaps.length >= 2
            ? "선택한 기간의 스냅샷이 부족합니다. 다른 기간을 선택해 보세요."
            : "스냅샷이 쌓이면 추이가 표시됩니다."}
        </p>
      </Card>
    );
  }

  const values = points.map((p) => p.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(max - min, 1);
  const w = 340;
  const h = 116;
  const padX = 8;
  const padT = 12;
  const padB = 10;
  const innerW = w - padX * 2;
  const innerH = h - padT - padB;

  const xy = points.map((p, i) => {
    const x = padX + (i * innerW) / Math.max(points.length - 1, 1);
    const y = padT + ((max - p.value) / span) * innerH;
    return { x, y };
  });

  const linePoints = xy.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const areaPath = `M ${xy[0].x.toFixed(1)} ${h - padB} L ${xy
    .map((c) => `${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(" L ")} L ${xy[xy.length - 1].x.toFixed(1)} ${h - padB} Z`;

  const first = points[0];
  const last = points[points.length - 1];
  const clampedIdx =
    activeIdx != null && activeIdx >= 0 && activeIdx < points.length
      ? activeIdx
      : null;
  const inspected = clampedIdx != null ? points[clampedIdx] : null;
  const inspectedCoord = clampedIdx != null ? xy[clampedIdx] : null;
  const change = (inspected ? inspected.value : last.value) - first.value;

  const indexLabel =
    benchmark?.indexKey === "nasdaq"
      ? "NASDAQ"
      : benchmark?.indexKey === "kospi"
        ? "KOSPI"
        : "S&P 500";

  function handlePointer(e: React.PointerEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width) return;
    const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const idx = Math.round(relX * (points.length - 1));
    setActiveIdx(idx);
  }

  return (
    <div className="space-y-3">
      <Card>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-[15px] font-extrabold tracking-tight text-ink">
              {title}
            </h2>
            <p className="mt-0.5 text-xs text-muted tabular-nums">
              {inspected
                ? `${inspected.date} 기준`
                : `${first.date} → ${last.date}`}
            </p>
          </div>
          <div className="shrink-0 text-right">
            {inspected ? (
              <div>
                <MoneyAmount amount={inspected.value} className="text-sm" />
              </div>
            ) : null}
            <SignedAmount amount={change} className={inspected ? "text-xs" : "text-sm"} />
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between gap-2">
          <div className="flex gap-1">
            {[3, 6, 12, 36].map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setMonths(m);
                  setActiveIdx(null);
                }}
                className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition press-card ${filterChipClass(
                  months === m
                )}`}
              >
                {m}M
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setMonths(null);
                setActiveIdx(null);
              }}
              className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition press-card ${filterChipClass(
                months === null
              )}`}
            >
              전체
            </button>
          </div>
          <span className="text-[10px] font-medium text-muted">
            터치로 일자 확인
          </span>
        </div>

        <svg
          viewBox={`0 0 ${w} ${h}`}
          className="mt-3 h-28 w-full touch-pan-y select-none"
          role="img"
          aria-label="순자산 추이"
          onPointerDown={handlePointer}
          onPointerMove={(e) => {
            if (e.buttons === 1 || e.pointerType === "mouse") {
              handlePointer(e);
            }
          }}
          onPointerLeave={() => setActiveIdx(null)}
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--brand)" stopOpacity="0.24" />
              <stop offset="100%" stopColor="var(--brand)" stopOpacity="0" />
            </linearGradient>
          </defs>

          <line
            x1={padX}
            x2={w - padX}
            y1={padT}
            y2={padT}
            stroke="var(--line)"
            strokeWidth="1"
            strokeDasharray="3 3"
          />
          <line
            x1={padX}
            x2={w - padX}
            y1={padT + innerH / 2}
            y2={padT + innerH / 2}
            stroke="var(--line)"
            strokeWidth="1"
            strokeDasharray="3 3"
          />
          <line
            x1={padX}
            x2={w - padX}
            y1={h - padB}
            y2={h - padB}
            stroke="var(--line)"
            strokeWidth="1"
          />

          <path d={areaPath} fill={`url(#${gradId})`} />

          <polyline
            fill="none"
            stroke="var(--brand)"
            strokeWidth="2.4"
            strokeLinejoin="round"
            strokeLinecap="round"
            points={linePoints}
          />

          {inspectedCoord ? (
            <g>
              <line
                x1={inspectedCoord.x}
                x2={inspectedCoord.x}
                y1={padT}
                y2={h - padB}
                stroke="var(--muted)"
                strokeWidth="1"
                strokeDasharray="2 2"
              />
              <circle
                cx={inspectedCoord.x}
                cy={inspectedCoord.y}
                r="4.5"
                fill="var(--brand)"
                stroke="var(--surface)"
                strokeWidth="2"
              />
            </g>
          ) : (
            <circle
              cx={xy[xy.length - 1].x}
              cy={xy[xy.length - 1].y}
              r="3.2"
              fill="var(--brand)"
            />
          )}
        </svg>

        <div className="mt-1 flex justify-between text-[11px] font-semibold tabular-nums text-muted">
          <span className="sensitive-num">최저 {fmtCompactKrw(min)}</span>
          <span className="sensitive-num">최고 {fmtCompactKrw(max)}</span>
        </div>
      </Card>

      {benchmark && benchmark.portfolio.length > 1 ? (
        <DualLineChart
          title="수익률 비교 (시작=100)"
          subtitle={`내 투자자산 vs ${indexLabel}`}
          a={benchmark.portfolio}
          b={benchmark.index}
          aLabel="내 포트폴리오"
          bLabel={indexLabel}
        />
      ) : null}
    </div>
  );
}
