"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { quickUpdateOtherAssetValue } from "@/lib/actions/record";
import { calendarDaysBetween, todayKst } from "@/lib/dates";
import { SignedAmount, SignedPct } from "@/components/SignedValue";
import {
  Badge,
  Card,
  EmptyState,
  MoneyAmount,
  OwnerBadge,
  StatusBanner,
} from "@/components/ui";
import { fmtKrw } from "@/lib/money";
import {
  ASSET_KIND_KO,
  groupOtherByKind,
  otherAssetReturn,
  type OtherAssetRow,
} from "@/lib/portfolio";

const STALE_DAYS = 90;

function daysSinceUpdated(updatedAt: string | null | undefined, todayIso: string): number | null {
  if (!updatedAt) return null;
  const iso = String(updatedAt).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  return Math.max(0, calendarDaysBetween(iso, todayIso));
}

function OtherAssetItemRow({
  row,
  todayIso,
  onDone,
}: {
  row: OtherAssetRow;
  todayIso: string;
  onDone: (msg: string) => void;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [valStr, setValStr] = useState(String(Math.round(Number(row.value_krw || 0))));
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const ret = otherAssetReturn(row);
  const daysOld = daysSinceUpdated(row.updated_at, todayIso);
  const updatedIso = row.updated_at ? String(row.updated_at).slice(0, 10) : null;
  const isTrackableKind = ["real_estate", "pension", "insurance"].includes(
    row.asset_kind || ""
  );
  const isStale = isTrackableKind && daysOld !== null && daysOld >= STALE_DAYS;

  function submitQuick(mode: "update" | "confirm") {
    if (!row.id) return;
    const fd = new FormData();
    fd.set("id", row.id);
    fd.set("mode", mode);
    if (mode === "update") fd.set("value_krw", valStr);

    start(async () => {
      setErr(null);
      const res = await quickUpdateOtherAssetValue(fd);
      if (!res.ok) {
        setErr(res.message);
        return;
      }
      setOpen(false);
      router.refresh();
      onDone(`${row.name || "기타자산"}: ${res.message}`);
    });
  }

  return (
    <div className="border-b border-line px-4 py-3.5 last:border-b-0">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="truncate text-[15px] font-extrabold tracking-tight text-ink">
              {row.name || "기타자산"}
            </span>
            <OwnerBadge ownership={row.ownership} />
            {isStale ? <Badge tone="warn">시세 점검</Badge> : null}
          </div>
          <div className="mt-0.5 text-xs text-muted tabular-nums">
            {ASSET_KIND_KO[row.asset_kind || ""] || row.asset_kind || "기타"}
            {ret.cost !== null ? (
              <span className="sensitive-num"> · 매수 {fmtKrw(ret.cost)}</span>
            ) : (
              ""
            )}
            {updatedIso ? (
              <span className={isStale ? " font-bold text-warn" : ""}>
                {" "}
                · 갱신 {updatedIso}
                {daysOld !== null && daysOld > 0 ? ` (${daysOld}일 전)` : " (오늘)"}
              </span>
            ) : null}
          </div>
          {row.memo ? (
            <p className="mt-1 text-xs text-muted">{row.memo}</p>
          ) : null}
        </div>
        <div className="shrink-0 text-right">
          <div>
            <MoneyAmount
              amount={Number(row.value_krw || 0)}
              className="text-[15px]"
            />
          </div>
          {ret.pct !== null ? (
            <div className="mt-0.5 flex flex-wrap items-baseline justify-end gap-1">
              <SignedAmount amount={ret.pnl} className="text-xs" />
              <span className="text-xs font-bold text-muted">·</span>
              <SignedPct value={ret.pct} />
            </div>
          ) : (
            <div className="text-xs font-bold text-muted">시세</div>
          )}
        </div>
      </div>

      {row.id ? (
        <div className="mt-2 flex items-center justify-end gap-1.5">
          <button
            type="button"
            onClick={() => {
              setErr(null);
              setValStr(String(Math.round(Number(row.value_krw || 0))));
              setOpen((v) => !v);
            }}
            className={`rounded-lg px-2.5 py-1 text-[11px] font-extrabold transition press-card ${
              open
                ? "bg-surface-subtle text-muted ring-1 ring-line"
                : isStale
                  ? "bg-warn text-white shadow-sm"
                  : "bg-surface-subtle text-brand ring-1 ring-line hover:bg-canvas"
            }`}
          >
            {open ? "닫기" : "시세 갱신"}
          </button>
        </div>
      ) : null}

      {row.id && open ? (
        <div className="mt-2.5 space-y-2.5 rounded-xl bg-surface-subtle p-3 ring-1 ring-line">
          <label className="block space-y-1">
            <span className="text-[11px] font-bold text-muted">
              현재 시세 · 평가액 (원)
            </span>
            <input
              type="number"
              inputMode="numeric"
              min={0}
              step={1}
              value={valStr}
              onChange={(e) => setValStr(e.target.value)}
              className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm font-bold text-ink tabular-nums"
            />
          </label>
          {err ? <StatusBanner tone="error">{err}</StatusBanner> : null}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={pending}
              onClick={() => submitQuick("confirm")}
              className="rounded-lg bg-surface px-3 py-1.5 text-xs font-bold text-ink ring-1 ring-line press-card disabled:opacity-60"
            >
              {pending ? "처리 중…" : "변동 없음 (오늘 확인)"}
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => submitQuick("update")}
              className="rounded-lg bg-brand px-3.5 py-1.5 text-xs font-extrabold text-white shadow-sm press-card disabled:opacity-60"
            >
              {pending ? "저장 중…" : "시세 저장"}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function OtherAssetsPanel({
  rows,
  showBreakdown = true,
}: {
  rows: OtherAssetRow[];
  showBreakdown?: boolean;
}) {
  const [toast, setToast] = useState<string | null>(null);
  const todayIso = todayKst();
  const total = rows.reduce((s, r) => s + Number(r.value_krw || 0), 0);
  const byKind = groupOtherByKind(rows);
  const withCost = rows.filter((r) => Number(r.cost_krw) > 0);
  const costSum = withCost.reduce((s, r) => s + Number(r.cost_krw || 0), 0);
  const valueOnCost = withCost.reduce((s, r) => s + Number(r.value_krw || 0), 0);
  const totalPnl = costSum > 0 ? valueOnCost - costSum : null;
  const totalPct =
    costSum > 0 ? (100 * (valueOnCost - costSum)) / costSum : null;

  if (!rows.length) {
    return (
      <EmptyState
        message="등록된 기타자산이 없습니다. 부동산·연금·보험 등을 추가해 보세요."
        actionLabel="기타자산 등록하기"
        actionHref="/record?tab=wealth"
      />
    );
  }

  return (
    <div className="space-y-3">
      {toast ? <StatusBanner tone="success">{toast}</StatusBanner> : null}

      <Card padding="lg">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-bold text-muted">
            기타자산 시세 합계 · {rows.length}건
          </p>
          {totalPct !== null ? (
            <span className="inline-flex items-center rounded-full bg-surface-subtle px-2.5 py-0.5 ring-1 ring-line">
              <SignedPct value={totalPct} className="text-[11px]" />
            </span>
          ) : null}
        </div>
        <p className="mt-1.5 leading-tight">
          <MoneyAmount amount={total} className="text-[28px]" />
        </p>
        {totalPnl !== null ? (
          <div className="mt-1.5 flex flex-wrap items-baseline gap-x-2.5 text-xs font-semibold text-muted">
            <span>
              매수가 <MoneyAmount amount={costSum} className="text-xs" tone="muted" />
            </span>
            <span className="inline-flex items-baseline gap-1">
              <span>손익</span>
              <SignedAmount amount={totalPnl} className="text-xs" />
            </span>
          </div>
        ) : null}
        {showBreakdown && byKind.length ? (
          <div className="mt-3.5 space-y-2 border-t border-line pt-3">
            {byKind.map((k) => (
              <div
                key={k.kind}
                className="flex items-center justify-between text-sm"
              >
                <span className="font-semibold text-muted">{k.label}</span>
                <span className="inline-flex items-baseline gap-2">
                  <MoneyAmount amount={k.value} className="text-sm" />
                  <span className="text-xs font-bold tabular-nums text-muted">
                    {k.pct.toFixed(0)}%
                  </span>
                </span>
              </div>
            ))}
          </div>
        ) : null}
      </Card>

      <Card padding="none" overflow>
        {rows
          .slice()
          .sort((a, b) => Number(b.value_krw || 0) - Number(a.value_krw || 0))
          .map((r, i) => (
            <OtherAssetItemRow
              key={r.id || `${r.name}-${i}`}
              row={r}
              todayIso={todayIso}
              onDone={(msg) => setToast(msg)}
            />
          ))}
      </Card>
    </div>
  );
}
