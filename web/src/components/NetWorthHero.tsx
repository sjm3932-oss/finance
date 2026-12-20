import { SignedAmount, SignedPct } from "@/components/SignedValue";
import { Card, MetricTile, MoneyAmount } from "@/components/ui";
import type { NetWorth } from "@/lib/portfolio";

const ALLOC_SEGMENTS = [
  { key: "invest", label: "투자", color: "var(--chart-invest)" },
  { key: "deposits", label: "예적금", color: "var(--chart-deposit)" },
  { key: "cash", label: "현금", color: "var(--chart-cash)" },
  { key: "other", label: "기타", color: "var(--chart-other)" },
] as const;

export function NetWorthHero({
  nw,
  returnPct,
  monthChange,
  monthChangePct,
}: {
  nw: NetWorth;
  returnPct: number | null;
  monthChange?: number | null;
  monthChangePct?: number | null;
}) {
  const grossPositive = Math.max(nw.gross, 0);
  const segments = ALLOC_SEGMENTS.map((seg) => {
    const val = Math.max(nw[seg.key], 0);
    const pct = grossPositive > 0 ? (val / grossPositive) * 100 : 0;
    return { ...seg, value: val, pct };
  }).filter((s) => s.value > 0);

  const cells: Array<{
    label: string;
    amount: number;
    prefix?: string;
    href?: string;
    tone?: "ink" | "down";
  }> = [
    { label: "투자자산", amount: nw.invest, href: "/holdings" },
    { label: "현금·예수금", amount: nw.cash, href: "/more/net-worth" },
    { label: "예적금", amount: nw.deposits, href: "/more/deposits" },
    { label: "기타자산", amount: nw.other, href: "/more/other-assets" },
    {
      label: "부채",
      amount: nw.debt,
      prefix: nw.debt > 0 ? "-" : "",
      href: "/more/debts",
      tone: nw.debt > 0 ? "down" : "ink",
    },
    { label: "총자산", amount: nw.gross },
  ];

  return (
    <Card padding="lg">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-bold text-muted">순자산</p>
        {returnPct !== null ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-surface-subtle px-2.5 py-1 text-[11px] font-bold text-muted ring-1 ring-line">
            <span>투자</span>
            <SignedPct value={returnPct} className="text-[11px]" />
          </span>
        ) : null}
      </div>

      <p className="mt-1.5 leading-tight">
        <MoneyAmount amount={nw.net} className="text-[30px]" />
      </p>

      {monthChange != null ? (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs font-semibold text-muted">
          <span>월초 대비</span>
          <SignedAmount amount={monthChange} className="text-xs" />
          {monthChangePct != null ? (
            <SignedPct value={monthChangePct} className="text-[11px]" />
          ) : null}
        </div>
      ) : (
        <p className="mt-1 text-xs text-muted">
          투자 + 현금 + 예적금 + 기타 − 부채
        </p>
      )}

      {segments.length > 0 ? (
        <div className="mt-4">
          <div
            className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-surface-subtle"
            role="img"
            aria-label={segments
              .map((s) => `${s.label} ${s.pct.toFixed(0)}%`)
              .join(", ")}
          >
            {segments.map((s) => (
              <div
                key={s.key}
                style={{ width: `${Math.max(s.pct, 2)}%`, background: s.color }}
                className="h-full first:rounded-l-full last:rounded-r-full"
              />
            ))}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-semibold text-muted">
            {segments.map((s) => (
              <span key={s.key} className="inline-flex items-center gap-1">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ background: s.color }}
                />
                <span>{s.label}</span>
                <span className="font-bold tabular-nums text-ink">
                  {s.pct.toFixed(0)}%
                </span>
              </span>
            ))}
          </div>
        </div>
      ) : null}

      <div className="mt-4 grid grid-cols-2 gap-2 border-t border-line pt-4 sm:grid-cols-3">
        {cells.map((c) => (
          <MetricTile
            key={c.label}
            label={c.label}
            href={c.href}
            value={
              <MoneyAmount
                amount={c.amount}
                prefix={c.prefix}
                tone={c.tone ?? "ink"}
                className="text-[15px]"
              />
            }
          />
        ))}
      </div>
    </Card>
  );
}
