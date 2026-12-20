import { Card, EmptyState, MoneyAmount, OwnerBadge } from "@/components/ui";
import { accountProductCode, accountSubLabel } from "@/lib/portfolio";

type CashAccount = {
  id: string;
  institution: string;
  account_type: string;
  ownership: string;
  currency: string;
  cash_balance: number;
  memo?: string | null;
};

export function CashAccountsPanel({ rows }: { rows: CashAccount[] }) {
  if (!rows.length) {
    return <EmptyState message="표시할 현금 잔고가 없습니다." compact />;
  }

  return (
    <Card padding="none" overflow>
      {rows.map((a) => (
        <div
          key={a.id}
          className="flex items-center justify-between gap-3 border-b border-line px-4 py-3.5 last:border-b-0"
        >
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-[15px] font-extrabold tracking-tight text-ink">
                {a.institution}
              </span>
              <OwnerBadge ownership={a.ownership} />
            </div>
            <div className="mt-0.5 text-xs text-muted">
              {accountProductCode(a.memo) ? `${accountSubLabel(a)} · ` : ""}
              {a.account_type} · {a.currency}
            </div>
          </div>
          <div className="shrink-0 text-right">
            <MoneyAmount
              amount={a.cash_balance}
              currency={a.currency}
              className="text-[15px]"
            />
          </div>
        </div>
      ))}
    </Card>
  );
}
