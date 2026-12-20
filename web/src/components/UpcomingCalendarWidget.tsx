"use client";

import Link from "next/link";
import { useMemo } from "react";
import {
  formatDdayBadge,
  getUpcomingCalendarEvents,
  type CalendarEvent,
  type CalendarInput,
} from "@/lib/calendar";
import { fmtCompactKrw } from "@/lib/money";
import {
  Badge,
  Card,
  IconCalendar,
  IconChevronRight,
  OwnerBadge,
  SectionHeader,
} from "@/components/ui";

function ddayTone(ev: CalendarEvent): "warn" | "brand" | "down" | "neutral" {
  if (ev.status === "overdue" || ev.category === "maturity") return "warn";
  if ((ev.daysUntil ?? 99) === 0) return "brand";
  if ((ev.daysUntil ?? 99) <= 3) return "down";
  return "neutral";
}

function amountDisplay(ev: CalendarEvent): { text: string; toneClass: string } {
  if (ev.amountKrw <= 0) {
    return { text: "체크", toneClass: "text-muted" };
  }
  const compact = fmtCompactKrw(ev.amountKrw);
  const approx = ev.status === "estimated" ? "≈" : "";
  if (ev.meta?.isDebtMaturity) {
    return { text: `잔금 ${compact}`, toneClass: "text-warn" };
  }
  if (ev.direction === "inflow") {
    return { text: `${approx}+${compact}`, toneClass: "text-brand-dark" };
  }
  if (ev.direction === "outflow") {
    return { text: `-${compact}`, toneClass: "text-up" };
  }
  if (ev.direction === "transfer") {
    return { text: `적립 ${compact}`, toneClass: "text-down" };
  }
  return { text: compact, toneClass: "text-ink" };
}

function shortDateKo(iso: string): string {
  const [, m, d] = iso.split("-").map(Number);
  if (!m || !d) return iso;
  return `${m}/${d}`;
}

export function UpcomingCalendarWidget({
  input,
  ownership,
}: {
  input: CalendarInput;
  ownership?: string | null;
}) {
  const upcoming = useMemo(
    () =>
      getUpcomingCalendarEvents(input, {
        ownership: ownership || null,
        daysAhead: 60,
        limit: 3,
      }),
    [input, ownership]
  );

  const calendarHref = ownership ? `/calendar?own=${ownership}` : "/calendar";

  return (
    <Card>
      <SectionHeader
        title="다가오는 금융 일정"
        subtitle="대출·적금 납입 · 만기 · 예상 배당"
        action={{ label: "캘린더 보기", href: calendarHref }}
      />

      {upcoming.length > 0 ? (
        <div className="mt-3 divide-y divide-line">
          {upcoming.map((ev) => {
            const dday = formatDdayBadge(ev.daysUntil ?? 0, ev.status);
            const amt = amountDisplay(ev);
            const targetParams = new URLSearchParams();
            targetParams.set("date", ev.date);
            if (ownership) targetParams.set("own", ownership);
            const itemHref = `/calendar?${targetParams.toString()}`;

            return (
              <Link
                key={ev.id}
                href={itemHref}
                prefetch
                className="-mx-2 flex items-center justify-between gap-2.5 rounded-xl px-2 py-2.5 press-row"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <Badge tone={ddayTone(ev)} className="min-w-[2.9rem] justify-center tabular-nums">
                    {dday}
                  </Badge>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-[13px] font-extrabold tracking-tight text-ink">
                        {ev.title}
                      </span>
                      {ev.status === "estimated" ? (
                        <Badge tone="neutral">예상</Badge>
                      ) : null}
                      <OwnerBadge ownership={ev.ownership} />
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-muted tabular-nums">
                      {shortDateKo(ev.date)} · {ev.subtitle}
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <span
                    className={`sensitive-num text-xs font-extrabold tabular-nums ${amt.toneClass}`}
                  >
                    {amt.text}
                  </span>
                  <IconChevronRight size={13} className="text-muted opacity-60" />
                </div>
              </Link>
            );
          })}
        </div>
      ) : (
        <Link
          href={calendarHref}
          prefetch
          className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-surface-subtle px-3 py-2.5 press-card hover:bg-canvas"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-warn-soft text-warn">
              <IconCalendar size={16} />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-extrabold text-ink">
                다가오는 60일 내 예정 일정이 없습니다
              </p>
              <p className="mt-0.5 truncate text-[11px] text-muted">
                대출·적금 납입일이나 만기일을 등록하면 자동으로 표시됩니다
              </p>
            </div>
          </div>
          <IconChevronRight size={14} className="shrink-0 text-muted" />
        </Link>
      )}
    </Card>
  );
}
