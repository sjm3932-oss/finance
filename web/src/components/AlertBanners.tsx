"use client";

import Link from "next/link";
import { useState } from "react";
import type { WealthAlert } from "@/lib/portfolio";
import { IconChevronRight, IconClose } from "@/components/ui/Icons";

function alertActionHref(a: WealthAlert): { href: string; label: string } | null {
  if (a.alert_kind === "asset_stale") {
    return { href: "/more/other-assets", label: "시세 갱신" };
  }
  if (a.id.startsWith("dep-due-")) {
    return { href: "/more/deposits", label: "예적금 보기" };
  }
  if (a.alert_kind === "debt_due") {
    return { href: "/more/debts", label: "부채 보기" };
  }
  return null;
}

export function AlertBanners({ alerts }: { alerts: WealthAlert[] }) {
  const [dismissed, setDismissed] = useState<string[]>([]);

  const visible = alerts.filter((a) => !dismissed.includes(a.id)).slice(0, 5);
  if (!visible.length) return null;

  return (
    <div className="space-y-2">
      {visible.map((a) => {
        const isWarn =
          a.alert_kind === "debt_due" ||
          a.alert_kind === "asset_stale" ||
          a.title.includes("만기") ||
          a.title.includes("주의") ||
          a.title.includes("점검");
        const action = alertActionHref(a);
        return (
          <div
            key={a.id}
            className={`relative flex items-start gap-2.5 rounded-2xl border bg-surface px-3.5 py-3 shadow-soft ${
              isWarn ? "border-warn-line" : "border-line"
            }`}
          >
            <span
              aria-hidden
              className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-extrabold ${
                isWarn
                  ? "bg-warn-soft text-warn"
                  : "bg-brand-soft text-brand-dark"
              }`}
            >
              {isWarn ? "!" : "i"}
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-extrabold tracking-tight text-ink">
                {a.title}
              </div>
              {a.body ? (
                <p className="mt-0.5 text-xs leading-relaxed text-muted">
                  {a.body}
                </p>
              ) : null}
              {action ? (
                <Link
                  href={action.href}
                  prefetch
                  className="mt-1.5 inline-flex items-center gap-0.5 text-xs font-extrabold text-brand hover:underline"
                >
                  <span>{action.label}</span>
                  <IconChevronRight size={12} />
                </Link>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => setDismissed((prev) => [...prev, a.id])}
              aria-label="알림 닫기"
              className="-mr-1 -mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-muted hover:bg-surface-subtle hover:text-ink press-icon"
            >
              <IconClose size={14} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
