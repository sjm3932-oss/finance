"use client";

import { useState } from "react";
import type { WealthAlert } from "@/lib/portfolio";

export function AlertBanners({ alerts }: { alerts: WealthAlert[] }) {
  const [dismissed, setDismissed] = useState<string[]>([]);

  const visible = alerts.filter((a) => !dismissed.includes(a.id)).slice(0, 5);
  if (!visible.length) return null;

  return (
    <div className="space-y-2">
      {visible.map((a) => {
        const isWarn =
          a.alert_kind === "debt_due" ||
          a.title.includes("만기") ||
          a.title.includes("주의");
        return (
          <div
            key={a.id}
            className={`relative flex items-start gap-2.5 rounded-2xl border bg-surface px-3.5 py-3 shadow-soft ${
              isWarn ? "border-amber-300/70 dark:border-amber-500/40" : "border-line"
            }`}
          >
            <span
              aria-hidden
              className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-extrabold ${
                isWarn
                  ? "bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300"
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
            </div>
            <button
              type="button"
              onClick={() => setDismissed((prev) => [...prev, a.id])}
              aria-label="알림 닫기"
              className="-mr-1 -mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-muted transition hover:bg-canvas hover:text-ink"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
                <path
                  d="M6 6l12 12M18 6L6 18"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </div>
        );
      })}
    </div>
  );
}
