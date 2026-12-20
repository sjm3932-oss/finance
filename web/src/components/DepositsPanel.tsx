import { Card, EmptyState, MoneyAmount, OwnerBadge } from "@/components/ui";
import { fmtKrw } from "@/lib/money";
import {
  DEPOSIT_KIND_KO,
  depositBalance,
  depositExpectedInterest,
  installmentProgress,
  type DepositRow,
} from "@/lib/portfolio";

export function DepositsPanel({ rows }: { rows: DepositRow[] }) {
  const total = rows.reduce((s, r) => s + depositBalance(r), 0);

  if (!rows.length) {
    return (
      <EmptyState
        message="등록된 예적금이 없습니다. 적금은 월 납입액, 예금은 원금·이율·만기를 추가하세요."
        actionLabel="예적금 등록하기"
        actionHref="/record?tab=deposit"
      />
    );
  }

  return (
    <div className="space-y-3">
      <Card padding="lg">
        <p className="text-xs font-bold text-muted">예적금 합계 · {rows.length}건</p>
        <p className="mt-1.5 leading-tight">
          <MoneyAmount amount={total} className="text-[28px]" />
        </p>
      </Card>

      <Card padding="none" overflow>
        {rows
          .slice()
          .sort((a, b) => depositBalance(b) - depositBalance(a))
          .map((r, i) => {
            const expected = depositExpectedInterest(r);
            const rate = Number(r.interest_rate || 0);
            const maturity = r.maturity_date
              ? String(r.maturity_date).slice(0, 10)
              : null;
            const prog = installmentProgress(r);
            return (
              <div
                key={r.id || `${r.name}-${i}`}
                className="border-b border-line px-4 py-3.5 last:border-b-0"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-[15px] font-extrabold tracking-tight text-ink">
                        {r.name || "예적금"}
                      </span>
                      <OwnerBadge ownership={r.ownership} />
                    </div>
                    <div className="mt-0.5 text-xs text-muted tabular-nums">
                      {r.institution || "금융기관"}
                      {" · "}
                      {DEPOSIT_KIND_KO[r.deposit_kind || ""] ||
                        r.deposit_kind ||
                        "예적금"}
                      {prog
                        ? ` · ${prog.paymentsMade}/${prog.paymentsTotal}회 · 월 ${fmtKrw(prog.monthly)}`
                        : ""}
                      {r.payment_day ? ` · 매월 ${r.payment_day}일` : ""}
                      {rate > 0 ? ` · 연 ${rate}%` : ""}
                      {maturity ? ` · 만기 ${maturity}` : ""}
                    </div>
                    {r.memo ? (
                      <p className="mt-1 text-xs text-muted">{r.memo}</p>
                    ) : null}
                  </div>
                  <div className="shrink-0 text-right">
                    <div>
                      <MoneyAmount
                        amount={depositBalance(r)}
                        className="text-[15px]"
                      />
                    </div>
                    {(() => {
                      if (prog) {
                        return (
                          <div className="sensitive-num text-xs font-bold tabular-nums text-muted">
                            만기≈{fmtKrw(prog.maturityValue)}
                          </div>
                        );
                      }
                      if (expected != null) {
                        return (
                          <div className="sensitive-num text-xs font-bold tabular-nums text-muted">
                            만기이자≈{fmtKrw(expected)}
                          </div>
                        );
                      }
                      return (
                        <div className="text-xs font-bold text-muted">잔액</div>
                      );
                    })()}
                  </div>
                </div>
              </div>
            );
          })}
      </Card>
    </div>
  );
}
