import { SignedAmount, SignedPct } from "@/components/SignedValue";
import { Card, EmptyState, MoneyAmount, OwnerBadge } from "@/components/ui";
import { fmtKrw } from "@/lib/money";
import {
  ASSET_KIND_KO,
  groupOtherByKind,
  otherAssetReturn,
  type OtherAssetRow,
} from "@/lib/portfolio";

export function OtherAssetsPanel({
  rows,
  showBreakdown = true,
}: {
  rows: OtherAssetRow[];
  showBreakdown?: boolean;
}) {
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
          .map((r, i) => {
            const ret = otherAssetReturn(r);
            return (
              <div
                key={r.id || `${r.name}-${i}`}
                className="border-b border-line px-4 py-3.5 last:border-b-0"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-[15px] font-extrabold tracking-tight text-ink">
                        {r.name || "기타자산"}
                      </span>
                      <OwnerBadge ownership={r.ownership} />
                    </div>
                    <div className="mt-0.5 text-xs text-muted tabular-nums">
                      {ASSET_KIND_KO[r.asset_kind || ""] ||
                        r.asset_kind ||
                        "기타"}
                      {ret.cost !== null ? (
                        <span className="sensitive-num">
                          {" "}
                          · 매수 {fmtKrw(ret.cost)}
                        </span>
                      ) : (
                        ""
                      )}
                    </div>
                    {r.memo ? (
                      <p className="mt-1 text-xs text-muted">{r.memo}</p>
                    ) : null}
                  </div>
                  <div className="shrink-0 text-right">
                    <div>
                      <MoneyAmount
                        amount={Number(r.value_krw || 0)}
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
              </div>
            );
          })}
      </Card>
    </div>
  );
}
