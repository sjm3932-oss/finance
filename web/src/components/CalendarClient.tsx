"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import {
  CALENDAR_CATEGORY_KO,
  buildMonthCalendarEvents,
  buildMonthGrid,
  formatDdayBadge,
  formatYm,
  getUpcomingCalendarEvents,
  shiftYearMonth,
  summarizeMonthCashflow,
  type CalendarEvent,
  type CalendarEventCategory,
  type CalendarInput,
} from "@/lib/calendar";
import {
  createCalendarSchedule,
  deleteCalendarSchedule,
  recordDebtPayment,
} from "@/lib/actions/record";
import { parseIsoDate } from "@/lib/dates";
import { fmtCompactKrw, fmtKrw, fmtMoney } from "@/lib/money";
import { OWNERSHIP_KO } from "@/lib/portfolio";
import {
  Badge,
  Card,
  CardHeader,
  EmptyState,
  IconBack,
  IconChevronRight,
  IconPlus,
  MetricTile,
  MoneyAmount,
  OwnerBadge,
  StatusBanner,
  filterChipClass,
} from "@/components/ui";
import { Field, inputClass } from "@/components/record/FormUI";

type ViewMode = "month" | "upcoming";
type CategoryFilter = "all" | CalendarEventCategory;

const OWNER_OPTS = [
  { value: "전체", label: "전체", dot: null },
  { value: "mine", label: OWNERSHIP_KO.mine, dot: "var(--owner-mine)" },
  { value: "spouse", label: OWNERSHIP_KO.spouse, dot: "var(--owner-spouse)" },
] as const;

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"] as const;

const CATEGORY_CHIPS: { id: CategoryFilter; label: string }[] = [
  { id: "all", label: "전체" },
  { id: "debt_payment", label: "대출" },
  { id: "deposit_payment", label: "예적금" },
  { id: "custom", label: "세금·일정" },
  { id: "maturity", label: "만기" },
  { id: "dividend", label: "배당" },
  { id: "trade", label: "매매" },
];

type TaxPreset = {
  label: string;
  title: string;
  kind: "tax" | "insurance" | "real_estate" | "income" | "other";
  direction: "outflow" | "inflow" | "info";
  recurrence: "once" | "monthly" | "yearly";
  monthDay: string; // MM-DD
  memo: string;
};

const TAX_PRESETS: TaxPreset[] = [
  {
    label: "재산세 1기 (7월)",
    title: "재산세 1기분 (주택)",
    kind: "tax",
    direction: "outflow",
    recurrence: "yearly",
    monthDay: "07-31",
    memo: "주택 재산세 절반 납부 기한",
  },
  {
    label: "재산세 2기 (9월)",
    title: "재산세 2기분 (주택)",
    kind: "tax",
    direction: "outflow",
    recurrence: "yearly",
    monthDay: "09-30",
    memo: "주택 재산세 나머지 납부 기한",
  },
  {
    label: "해외주식 양도세 (5월)",
    title: "해외주식 양도세 신고·납부",
    kind: "tax",
    direction: "outflow",
    recurrence: "yearly",
    monthDay: "05-31",
    memo: "전년도 해외주식 양도차익 250만 원 초과분",
  },
  {
    label: "종부세 (12월)",
    title: "종합부동산세 납부",
    kind: "tax",
    direction: "outflow",
    recurrence: "yearly",
    monthDay: "12-15",
    memo: "보유세 고지 확인",
  },
  {
    label: "자동차세 (6월)",
    title: "자동차세 납부",
    kind: "tax",
    direction: "outflow",
    recurrence: "yearly",
    monthDay: "06-30",
    memo: "연납 또는 1기분",
  },
  {
    label: "금리 갱신 점검",
    title: "주담대 금리 갱신 확인",
    kind: "real_estate",
    direction: "info",
    recurrence: "once",
    monthDay: "",
    memo: "금리 변동·대환 조건 확인",
  },
];

function categoryDotClass(cat: CalendarEventCategory): string {
  switch (cat) {
    case "debt_payment":
      return "bg-up";
    case "deposit_payment":
      return "bg-down";
    case "maturity":
      return "bg-warn";
    case "dividend":
      return "bg-brand";
    case "custom":
      return "bg-owner-mine";
    case "trade":
      return "bg-muted";
  }
}

function statusBadgeTone(
  ev: CalendarEvent
): "brand" | "warn" | "down" | "up" | "neutral" {
  if (ev.status === "overdue") return "warn";
  if (ev.category === "maturity") return ev.meta?.isDebtMaturity ? "warn" : "brand";
  if (ev.category === "custom") {
    return ev.meta?.scheduleKind === "tax" ? "warn" : "neutral";
  }
  if (ev.status === "estimated") return "neutral";
  if (ev.status === "completed") return "brand";
  if (ev.category === "deposit_payment") return "down";
  return "neutral";
}

function formatKoreanDateHeader(iso: string): string {
  const parts = parseIsoDate(iso);
  if (!parts) return iso;
  const [y, m, d] = parts;
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${m}월 ${d}일 (${WEEKDAYS[dow]})`;
}

function QuickScheduleForm({
  defaultDate,
  defaultOwner,
  onClose,
  onSaved,
}: {
  defaultDate: string;
  defaultOwner: string;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState("tax");
  const [direction, setDirection] = useState("outflow");
  const [recurrence, setRecurrence] = useState("yearly");
  const [eventDate, setEventDate] = useState(defaultDate);
  const [amount, setAmount] = useState("");
  const [ownership, setOwnership] = useState(
    defaultOwner === "mine" || defaultOwner === "spouse" ? defaultOwner : "joint"
  );
  const [memo, setMemo] = useState("");

  function applyPreset(preset: TaxPreset) {
    setErr(null);
    setTitle(preset.title);
    setKind(preset.kind);
    setDirection(preset.direction);
    setRecurrence(preset.recurrence);
    setMemo(preset.memo);
    if (preset.monthDay) {
      const yr = defaultDate.slice(0, 4);
      setEventDate(`${yr}-${preset.monthDay}`);
    }
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData();
    fd.set("title", title);
    fd.set("schedule_kind", kind);
    fd.set("direction", direction);
    fd.set("recurrence", recurrence);
    fd.set("event_date", eventDate);
    fd.set("amount_krw", amount);
    fd.set("ownership", ownership);
    fd.set("memo", memo);

    start(async () => {
      setErr(null);
      const res = await createCalendarSchedule(fd);
      if (!res.ok) {
        setErr(res.message);
        return;
      }
      router.refresh();
      onSaved(res.message);
    });
  }

  return (
    <Card padding="md" className="space-y-3 border-brand/40">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-extrabold text-ink">
            세금 · 금융 일정 추가
          </h2>
          <p className="mt-0.5 text-[11px] text-muted">
            프리셋을 누르면 세금 날짜·반복이 자동으로 채워집니다.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg px-2 py-1 text-xs font-bold text-muted hover:text-ink"
        >
          닫기
        </button>
      </div>

      {/* 1-tap Korean household tax presets */}
      <div className="flex flex-wrap gap-1.5">
        {TAX_PRESETS.map((p) => (
          <button
            key={p.label}
            type="button"
            onClick={() => applyPreset(p)}
            className="rounded-full bg-surface-subtle px-2.5 py-1 text-[11px] font-bold text-ink ring-1 ring-line transition hover:bg-canvas press-card"
          >
            + {p.label}
          </button>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="space-y-3 pt-1">
        <Field label="일정 이름">
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="예: 재산세 1기분, 자동차보험 갱신"
            className={inputClass}
          />
        </Field>

        <div className="grid grid-cols-2 gap-2.5">
          <Field label="기준 날짜">
            <input
              type="date"
              required
              value={eventDate}
              onChange={(e) => setEventDate(e.target.value)}
              className={inputClass}
            />
          </Field>
          <Field label="반복 주기">
            <select
              value={recurrence}
              onChange={(e) => setRecurrence(e.target.value)}
              className={inputClass}
            >
              <option value="yearly">매년 반복</option>
              <option value="monthly">매월 반복</option>
              <option value="once">1회 일정</option>
            </select>
          </Field>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <Field label="종류">
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value)}
              className={inputClass}
            >
              <option value="tax">세금</option>
              <option value="real_estate">부동산</option>
              <option value="insurance">보험</option>
              <option value="income">수입</option>
              <option value="other">기타</option>
            </select>
          </Field>
          <Field label="구분">
            <select
              value={direction}
              onChange={(e) => setDirection(e.target.value)}
              className={inputClass}
            >
              <option value="outflow">지출 (-)</option>
              <option value="inflow">수입 (+)</option>
              <option value="info">체크·메모</option>
            </select>
          </Field>
          <Field label="소유">
            <select
              value={ownership}
              onChange={(e) => setOwnership(e.target.value)}
              className={inputClass}
            >
              <option value="joint">공동</option>
              <option value="mine">정명</option>
              <option value="spouse">지수</option>
            </select>
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <Field label="예상 금액 (원, 선택)">
            <input
              type="number"
              inputMode="numeric"
              min={0}
              step={1}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="비우면 체크용 (0원)"
              className={inputClass}
            />
          </Field>
          <Field label="메모 (선택)">
            <input
              type="text"
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              placeholder="예: 위택스 납부"
              className={inputClass}
            />
          </Field>
        </div>

        {err ? <StatusBanner tone="error">{err}</StatusBanner> : null}

        <button
          type="submit"
          disabled={pending}
          className="w-full rounded-xl bg-brand px-4 py-2.5 text-sm font-extrabold text-white shadow-sm press-card disabled:opacity-60"
        >
          {pending ? "저장 중…" : "일정 저장"}
        </button>
      </form>
    </Card>
  );
}

function EventCardRow({
  ev,
  showDateBadge = false,
  onActionDone,
}: {
  ev: CalendarEvent;
  showDateBadge?: boolean;
  onActionDone: (msg: string) => void;
}) {
  const router = useRouter();
  const [openPay, setOpenPay] = useState(false);
  const [txDate, setTxDate] = useState(ev.date);
  const [principalStr, setPrincipalStr] = useState(
    String(Math.max(0, Math.round(ev.meta?.principalKrw ?? 0)))
  );
  const [interestStr, setInterestStr] = useState(
    String(Math.max(0, Math.round(ev.meta?.interestKrw ?? ev.amountKrw)))
  );
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const isEst = ev.status === "estimated";
  const isUsd =
    ev.currency && ev.currency.toUpperCase() === "USD" && ev.originalAmount != null;

  const canQuickPayDebt =
    ev.category === "debt_payment" &&
    (ev.status === "scheduled" || ev.status === "overdue") &&
    Boolean(ev.meta?.debtId);

  const canDeleteSchedule =
    ev.category === "custom" && Boolean(ev.meta?.scheduleId);

  const amountPrefix = ev.meta?.isDebtMaturity
    ? ""
    : ev.direction === "inflow"
      ? `${isEst ? "≈" : ""}+`
      : ev.direction === "outflow"
        ? "-"
        : "";
  const amountTone: "brand" | "up" | "down" | "ink" = ev.meta?.isDebtMaturity
    ? "ink"
    : ev.direction === "inflow"
      ? "brand"
      : ev.direction === "outflow"
        ? "up"
        : ev.direction === "transfer"
          ? "down"
          : "ink";

  function submitQuickPay(e: React.FormEvent) {
    e.preventDefault();
    if (!ev.meta?.debtId) return;
    const p = Number(principalStr || 0);
    const i = Number(interestStr || 0);
    const total = p + i;
    if (!Number.isFinite(total) || total <= 0) {
      setActionErr("원금과 이자 합계가 0원보다 커야 합니다.");
      return;
    }
    const fd = new FormData();
    fd.set("debt_id", ev.meta.debtId);
    fd.set("tx_date", txDate);
    fd.set("amount", String(total));
    fd.set("principal_portion", String(p));
    fd.set("interest_portion", String(i));
    fd.set("memo", "정기 원리금 납부");

    start(async () => {
      setActionErr(null);
      const res = await recordDebtPayment(fd);
      if (!res.ok) {
        setActionErr(res.message);
        return;
      }
      setOpenPay(false);
      router.refresh();
      onActionDone(`${ev.title} ${res.message}`);
    });
  }

  function handleDeleteSchedule() {
    if (!ev.meta?.scheduleId) return;
    if (!window.confirm(`'${ev.title}' 일정을 삭제할까요?`)) return;
    const fd = new FormData();
    fd.set("id", ev.meta.scheduleId);
    start(async () => {
      setActionErr(null);
      const res = await deleteCalendarSchedule(fd);
      if (!res.ok) {
        setActionErr(res.message);
        return;
      }
      router.refresh();
      onActionDone(res.message);
    });
  }

  const pNum = Number(principalStr || 0);
  const iNum = Number(interestStr || 0);
  const payTotal = (Number.isFinite(pNum) ? pNum : 0) + (Number.isFinite(iNum) ? iNum : 0);

  return (
    <div
      className={`${
        isEst
          ? "mx-3 my-2 rounded-xl border border-dashed border-brand/40 bg-brand-soft/20 px-3 py-3"
          : "border-b border-line px-4 py-3.5 last:border-b-0"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <span
            className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${categoryDotClass(
              ev.category
            )}`}
            aria-hidden
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              {showDateBadge && ev.daysUntil !== undefined ? (
                <Badge
                  tone={
                    ev.status === "overdue" || ev.category === "maturity"
                      ? "warn"
                      : ev.daysUntil === 0
                        ? "brand"
                        : "neutral"
                  }
                  className="tabular-nums"
                >
                  {formatDdayBadge(ev.daysUntil, ev.status)}
                </Badge>
              ) : null}
              {ev.href ? (
                <Link
                  href={ev.href}
                  prefetch
                  className="truncate text-[14px] font-extrabold tracking-tight text-ink hover:underline"
                >
                  {ev.title}
                </Link>
              ) : (
                <span className="truncate text-[14px] font-extrabold tracking-tight text-ink">
                  {ev.title}
                </span>
              )}
              <Badge tone={statusBadgeTone(ev)}>{ev.badge}</Badge>
              <OwnerBadge ownership={ev.ownership} />
            </div>
            <p className="mt-0.5 text-xs text-muted tabular-nums">
              {showDateBadge ? `${formatKoreanDateHeader(ev.date)} · ` : ""}
              {ev.subtitle}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 text-right">
          {ev.amountKrw > 0 ? (
            <div>
              <MoneyAmount
                amount={ev.amountKrw}
                prefix={amountPrefix}
                tone={amountTone}
                className="text-[14px]"
              />
              {ev.meta?.isDebtMaturity ? (
                <div className="text-[10px] font-bold text-warn">만기 잔금</div>
              ) : ev.direction === "transfer" ? (
                <div className="text-[10px] font-bold text-down">적립 · 저축</div>
              ) : isUsd ? (
                <div className="sensitive-num text-[10px] font-medium tabular-nums text-muted">
                  {isEst ? "≈" : ""}
                  {fmtMoney(ev.originalAmount, "USD")}
                </div>
              ) : null}
            </div>
          ) : (
            <span className="text-[11px] font-bold text-muted">체크</span>
          )}
          {ev.href && !canQuickPayDebt ? (
            <Link
              href={ev.href}
              prefetch
              aria-label={`${ev.title} 상세 보기`}
              className="flex h-6 w-6 items-center justify-center rounded-full text-muted hover:bg-surface-subtle hover:text-ink"
            >
              <IconChevronRight size={14} />
            </Link>
          ) : null}
        </div>
      </div>

      {/* Quick inline action row */}
      {canQuickPayDebt || canDeleteSchedule ? (
        <div className="mt-2.5 flex flex-wrap items-center justify-end gap-2 pl-4">
          {canQuickPayDebt ? (
            <button
              type="button"
              onClick={() => {
                setActionErr(null);
                setOpenPay((v) => !v);
              }}
              className={`rounded-lg px-2.5 py-1 text-xs font-extrabold transition press-card ${
                openPay
                  ? "bg-surface-subtle text-muted ring-1 ring-line"
                  : ev.status === "overdue"
                    ? "bg-warn text-white shadow-sm"
                    : "bg-brand-soft text-brand-dark"
              }`}
            >
              {openPay ? "닫기" : "납부 완료 기록"}
            </button>
          ) : null}
          {canDeleteSchedule ? (
            <button
              type="button"
              disabled={pending}
              onClick={handleDeleteSchedule}
              className="rounded-lg px-2 py-1 text-[11px] font-bold text-muted hover:bg-up-soft hover:text-up disabled:opacity-60"
            >
              {pending ? "삭제 중…" : "삭제"}
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Inline 1-click debt payment confirm form */}
      {canQuickPayDebt && openPay ? (
        <form
          onSubmit={submitQuickPay}
          className="mt-2.5 space-y-2.5 rounded-xl bg-surface-subtle p-3 ring-1 ring-line"
        >
          <div className="flex items-center justify-between text-[11px] font-bold text-muted">
            <span>원리금 납부 바로 기록</span>
            <span className="sensitive-num text-ink tabular-nums">
              합계 {fmtKrw(payTotal)}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <label className="block space-y-1">
              <span className="text-[10px] font-bold text-muted">납부일</span>
              <input
                type="date"
                required
                value={txDate}
                onChange={(e) => setTxDate(e.target.value)}
                className="w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-xs font-semibold text-ink tabular-nums"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[10px] font-bold text-muted">원금 (원)</span>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                step={1}
                value={principalStr}
                onChange={(e) => setPrincipalStr(e.target.value)}
                className="w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-xs font-semibold text-ink tabular-nums"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[10px] font-bold text-muted">이자 (원)</span>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                step={1}
                value={interestStr}
                onChange={(e) => setInterestStr(e.target.value)}
                className="w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-xs font-semibold text-ink tabular-nums"
              />
            </label>
          </div>
          {actionErr ? <StatusBanner tone="error">{actionErr}</StatusBanner> : null}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setOpenPay(false)}
              className="rounded-lg bg-surface px-3 py-1.5 text-xs font-bold text-muted ring-1 ring-line"
            >
              취소
            </button>
            <button
              type="submit"
              disabled={pending}
              className="rounded-lg bg-brand px-3.5 py-1.5 text-xs font-extrabold text-white shadow-sm press-card disabled:opacity-60"
            >
              {pending ? "반영 중…" : "납부 확정"}
            </button>
          </div>
        </form>
      ) : null}

      {actionErr && !openPay ? (
        <div className="mt-2">
          <StatusBanner tone="error">{actionErr}</StatusBanner>
        </div>
      ) : null}
    </div>
  );
}

export function CalendarClient({
  input,
  initialOwner,
  initialView,
  initialDate,
}: {
  input: CalendarInput;
  initialOwner?: string;
  initialView?: ViewMode;
  initialDate?: string;
}) {
  const todayIso = input.todayIso || "2026-01-01";
  const seedIso =
    initialDate && /^\d{4}-\d{2}-\d{2}$/.test(initialDate) ? initialDate : todayIso;
  const seedParts = parseIsoDate(seedIso) || parseIsoDate(todayIso) || [2026, 1, 1];

  const [owner, setOwner] = useState<string>(
    initialOwner === "mine" || initialOwner === "spouse" ? initialOwner : "전체"
  );
  const [view, setView] = useState<ViewMode>(
    initialView === "upcoming" ? "upcoming" : "month"
  );
  const [year, setYear] = useState<number>(seedParts[0]);
  const [month, setMonth] = useState<number>(seedParts[1]);
  const [selectedDate, setSelectedDate] = useState<string>(seedIso);
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [showAddForm, setShowAddForm] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const ownParam = owner === "mine" || owner === "spouse" ? owner : null;
  const currentYm = formatYm(year, month);
  const todayYm = todayIso.slice(0, 7);

  const monthAllWithTrades = useMemo(
    () =>
      buildMonthCalendarEvents(input, year, month, {
        ownership: ownParam,
        includeTrades: true,
      }),
    [input, year, month, ownParam]
  );

  const monthCashflowEvents = useMemo(
    () => monthAllWithTrades.filter((e) => e.category !== "trade"),
    [monthAllWithTrades]
  );

  const visibleMonthEvents = useMemo(() => {
    if (category === "all") return monthCashflowEvents;
    return monthAllWithTrades.filter((e) => e.category === category);
  }, [category, monthCashflowEvents, monthAllWithTrades]);

  const summary = useMemo(
    () => summarizeMonthCashflow(monthCashflowEvents),
    [monthCashflowEvents]
  );

  const overdueDebtEvents = useMemo(
    () =>
      monthCashflowEvents.filter(
        (e) => e.category === "debt_payment" && e.status === "overdue"
      ),
    [monthCashflowEvents]
  );

  const categoryCounts = useMemo(() => {
    const counts: Record<CategoryFilter, number> = {
      all: monthCashflowEvents.length,
      debt_payment: 0,
      deposit_payment: 0,
      custom: 0,
      maturity: 0,
      dividend: 0,
      trade: 0,
    };
    for (const e of monthAllWithTrades) {
      counts[e.category] += 1;
    }
    return counts;
  }, [monthAllWithTrades, monthCashflowEvents.length]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const ev of visibleMonthEvents) {
      const list = map.get(ev.date) || [];
      list.push(ev);
      map.set(ev.date, list);
    }
    return map;
  }, [visibleMonthEvents]);

  const gridCells = useMemo(() => buildMonthGrid(year, month), [year, month]);

  const selectedDayEvents = useMemo(
    () => eventsByDate.get(selectedDate) || [],
    [eventsByDate, selectedDate]
  );

  const activeDatesInMonth = useMemo(
    () => [...eventsByDate.keys()].sort(),
    [eventsByDate]
  );

  const upcomingEvents = useMemo(() => {
    const raw = getUpcomingCalendarEvents(input, {
      ownership: ownParam,
      daysAhead: 90,
    });
    if (category === "all" || category === "trade") return raw;
    return raw.filter((e) => e.category === category);
  }, [input, ownParam, category]);

  const upcomingGroups = useMemo(() => {
    const groups: { title: string; items: CalendarEvent[] }[] = [
      { title: "미기록 · 오늘", items: [] },
      { title: "이번 주 (7일 이내)", items: [] },
      { title: "30일 이내", items: [] },
      { title: "31~90일", items: [] },
    ];
    for (const ev of upcomingEvents) {
      const d = ev.daysUntil ?? 0;
      if (ev.status === "overdue" || d <= 0) groups[0].items.push(ev);
      else if (d <= 7) groups[1].items.push(ev);
      else if (d <= 30) groups[2].items.push(ev);
      else groups[3].items.push(ev);
    }
    return groups.filter((g) => g.items.length > 0);
  }, [upcomingEvents]);

  function moveMonth(delta: number) {
    const next = shiftYearMonth(year, month, delta);
    setYear(next.year);
    setMonth(next.month);
    const nextYm = formatYm(next.year, next.month);
    setSelectedDate(nextYm === todayYm ? todayIso : `${nextYm}-01`);
  }

  function jumpToToday() {
    const p = parseIsoDate(todayIso);
    if (!p) return;
    setYear(p[0]);
    setMonth(p[1]);
    setSelectedDate(todayIso);
  }

  return (
    <div className="space-y-4">
      {/* Top row: Owner filter + View switcher + Add schedule button */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className="inline-flex shrink-0 items-center rounded-xl bg-surface p-1 ring-1 ring-line"
          role="group"
          aria-label="소유자 필터"
        >
          {OWNER_OPTS.map((o) => {
            const active = owner === o.value;
            return (
              <button
                key={o.value}
                type="button"
                aria-pressed={active}
                onClick={() => setOwner(o.value)}
                className={`inline-flex min-h-8 items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                  active
                    ? "bg-brand text-white shadow-sm"
                    : "text-muted hover:text-ink"
                }`}
              >
                {o.dot ? (
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ background: active ? "#ffffff" : o.dot }}
                    aria-hidden
                  />
                ) : null}
                <span>{o.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5">
          <div
            className="inline-flex shrink-0 items-center rounded-xl bg-surface p-1 ring-1 ring-line"
            role="tablist"
            aria-label="캘린더 보기 방식"
          >
            {(
              [
                ["month", "달력"],
                ["upcoming", "다가오는 일정"],
              ] as const
            ).map(([id, label]) => {
              const active = view === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setView(id)}
                  className={`min-h-8 rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                    active
                      ? "bg-ink text-surface shadow-sm"
                      : "text-muted hover:text-ink"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className={`inline-flex min-h-10 shrink-0 items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-extrabold transition press-card ${
              showAddForm
                ? "bg-surface-subtle text-ink ring-1 ring-line"
                : "bg-brand text-white shadow-sm"
            }`}
          >
            <IconPlus size={14} />
            <span>일정</span>
          </button>
        </div>
      </div>

      {toast ? <StatusBanner tone="success">{toast}</StatusBanner> : null}

      {showAddForm ? (
        <QuickScheduleForm
          defaultDate={selectedDate}
          defaultOwner={owner}
          onClose={() => setShowAddForm(false)}
          onSaved={(msg) => {
            setShowAddForm(false);
            setToast(msg);
          }}
        />
      ) : null}

      {/* Overdue debt quick-jump banner */}
      {view === "month" && overdueDebtEvents.length > 0 ? (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-warn-line bg-warn-soft/70 px-3.5 py-2.5">
          <div className="min-w-0 text-xs font-bold text-warn">
            미기록 대출 납부 {overdueDebtEvents.length}건 · 탭해서 바로 납부 확정
          </div>
          <button
            type="button"
            onClick={() => {
              setCategory("all");
              setSelectedDate(overdueDebtEvents[0].date);
            }}
            className="shrink-0 rounded-lg bg-warn px-2.5 py-1 text-[11px] font-extrabold text-white press-card"
          >
            바로 보기
          </button>
        </div>
      ) : null}

      {/* Category Filter Chips */}
      <div
        className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-0.5 no-scrollbar"
        role="group"
        aria-label="일정 종류 필터"
      >
        {CATEGORY_CHIPS.filter((c) => !(view === "upcoming" && c.id === "trade")).map(
          (chip) => {
            const active = category === chip.id;
            const count = view === "month" ? categoryCounts[chip.id] : null;
            return (
              <button
                key={chip.id}
                type="button"
                aria-pressed={active}
                onClick={() => setCategory(chip.id)}
                className={`inline-flex min-h-8 shrink-0 items-center gap-1 rounded-full px-3 py-1 text-xs font-bold transition press-card ${filterChipClass(
                  active,
                  chip.id === "trade" ? "ink" : "brand"
                )}`}
              >
                <span>{chip.label}</span>
                {count !== null && count > 0 ? (
                  <span
                    className={`tabular-nums text-[10px] ${
                      active ? "opacity-85" : "text-muted"
                    }`}
                  >
                    {count}
                  </span>
                ) : null}
              </button>
            );
          }
        )}
      </div>

      {view === "month" ? (
        <>
          {/* Month Header + Cashflow Summary */}
          <Card padding="lg">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => moveMonth(-1)}
                  aria-label="이전 달"
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-surface-subtle text-ink press-icon hover:bg-canvas"
                >
                  <IconBack size={16} />
                </button>
                <h1 className="min-w-[6.5rem] text-center text-base font-extrabold tracking-tight text-ink tabular-nums">
                  {year}년 {month}월
                </h1>
                <button
                  type="button"
                  onClick={() => moveMonth(1)}
                  aria-label="다음 달"
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-surface-subtle text-ink press-icon hover:bg-canvas"
                >
                  <IconChevronRight size={16} />
                </button>
              </div>
              {currentYm !== todayYm || selectedDate !== todayIso ? (
                <button
                  type="button"
                  onClick={jumpToToday}
                  className="rounded-full bg-brand-soft px-3 py-1 text-xs font-extrabold text-brand-dark press-card"
                >
                  오늘
                </button>
              ) : (
                <span className="text-[11px] font-bold text-muted tabular-nums">
                  일정 {summary.eventCount}건
                </span>
              )}
            </div>

            <div className="mt-3.5 grid grid-cols-3 gap-2">
              <MetricTile
                label="들어올 돈"
                value={
                  <MoneyAmount
                    amount={summary.inflowKrw}
                    prefix={summary.inflowKrw > 0 ? "+" : ""}
                    tone={summary.inflowKrw > 0 ? "brand" : "muted"}
                    className="text-xs"
                  />
                }
                sub={
                  summary.estimatedInflowKrw > 0 ? (
                    <span className="text-[10px]">예상 포함</span>
                  ) : undefined
                }
              />
              <MetricTile
                label="나갈 돈"
                value={
                  <MoneyAmount
                    amount={summary.outflowKrw}
                    prefix={summary.outflowKrw > 0 ? "-" : ""}
                    tone={summary.outflowKrw > 0 ? "up" : "muted"}
                    className="text-xs"
                  />
                }
                sub={
                  summary.overdueCount > 0 ? (
                    <span className="text-[10px] font-bold text-warn">
                      미기록 {summary.overdueCount}건
                    </span>
                  ) : undefined
                }
              />
              <MetricTile
                label="적립 · 저축"
                value={
                  <MoneyAmount
                    amount={summary.transferKrw}
                    tone={summary.transferKrw > 0 ? "down" : "muted"}
                    className="text-xs"
                  />
                }
                sub={
                  summary.transferKrw > 0 ? (
                    <span className="text-[10px]">적금·청약</span>
                  ) : undefined
                }
              />
            </div>

            {summary.remainingOutflowKrw > 0 || summary.maturityCount > 0 ? (
              <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line pt-2.5 text-[11px] font-semibold text-muted tabular-nums">
                {summary.remainingOutflowKrw > 0 ? (
                  <span className="sensitive-num">
                    남은 예정 출금{" "}
                    <strong className="text-ink">
                      {fmtKrw(summary.remainingOutflowKrw)}
                    </strong>
                  </span>
                ) : null}
                {summary.maturityCount > 0 ? (
                  <span className="text-warn">
                    만기 도래 {summary.maturityCount}건
                  </span>
                ) : null}
              </div>
            ) : null}
          </Card>

          {/* Monthly Calendar Grid */}
          <Card padding="sm">
            <div className="grid grid-cols-7 pb-1.5 text-center text-[11px] font-bold">
              {WEEKDAYS.map((w, i) => (
                <div
                  key={w}
                  className={
                    i === 0
                      ? "text-up"
                      : i === 6
                        ? "text-down"
                        : "text-muted"
                  }
                >
                  {w}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1">
              {gridCells.map((cell) => {
                const dayEvents = cell.inMonth
                  ? eventsByDate.get(cell.date) || []
                  : [];
                const isToday = cell.date === todayIso;
                const isSelected = cell.inMonth && cell.date === selectedDate;
                const hasMaturity = dayEvents.some((e) => e.category === "maturity");
                const hasOverdue = dayEvents.some((e) => e.status === "overdue");
                const uniqueCats = [...new Set(dayEvents.map((e) => e.category))].slice(
                  0,
                  4
                );

                const dayInflow = dayEvents
                  .filter((e) => e.direction === "inflow")
                  .reduce((s, e) => s + e.amountKrw, 0);
                const dayOutflow = dayEvents
                  .filter((e) => e.direction === "outflow")
                  .reduce((s, e) => s + e.amountKrw, 0);
                const dayTransfer = dayEvents
                  .filter((e) => e.direction === "transfer")
                  .reduce((s, e) => s + e.amountKrw, 0);

                let cellAmount: { text: string; cls: string } | null = null;
                if (dayInflow > 0 && dayOutflow === 0) {
                  const estOnly = dayEvents
                    .filter((e) => e.direction === "inflow")
                    .every((e) => e.status === "estimated");
                  cellAmount = {
                    text: `${estOnly ? "≈" : ""}+${fmtCompactKrw(dayInflow)}`,
                    cls: "text-brand-dark",
                  };
                } else if (dayOutflow > 0 && dayInflow === 0) {
                  cellAmount = {
                    text: `-${fmtCompactKrw(dayOutflow)}`,
                    cls: "text-up",
                  };
                } else if (dayInflow > 0 && dayOutflow > 0) {
                  const net = dayInflow - dayOutflow;
                  cellAmount = {
                    text: `${net >= 0 ? "+" : "-"}${fmtCompactKrw(Math.abs(net))}`,
                    cls: net >= 0 ? "text-brand-dark" : "text-up",
                  };
                } else if (dayTransfer > 0) {
                  cellAmount = {
                    text: fmtCompactKrw(dayTransfer),
                    cls: "text-down",
                  };
                }

                const dayLabelText = `${cell.date}${
                  dayEvents.length ? `, 일정 ${dayEvents.length}건` : ""
                }`;

                return (
                  <button
                    key={cell.date}
                    type="button"
                    disabled={!cell.inMonth}
                    aria-pressed={isSelected}
                    aria-label={dayLabelText}
                    onClick={() => setSelectedDate(cell.date)}
                    className={`relative flex min-h-[3.6rem] flex-col items-center justify-start rounded-xl px-0.5 py-1.5 text-center transition ${
                      !cell.inMonth
                        ? "pointer-events-none opacity-25"
                        : isSelected
                          ? "bg-brand-soft ring-2 ring-brand"
                          : hasMaturity || hasOverdue
                            ? "bg-warn-soft/45 ring-1 ring-warn-line hover:bg-warn-soft/70"
                            : "hover:bg-surface-subtle"
                    }`}
                  >
                    <span
                      className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-extrabold tabular-nums ${
                        isToday
                          ? "bg-brand text-white"
                          : cell.dow === 0
                            ? "text-up"
                            : cell.dow === 6
                              ? "text-down"
                              : "text-ink"
                      }`}
                    >
                      {cell.day}
                    </span>

                    {uniqueCats.length > 0 ? (
                      <div className="mt-1 flex items-center justify-center gap-0.5">
                        {uniqueCats.map((cat) => (
                          <span
                            key={cat}
                            className={`h-1.5 w-1.5 rounded-full ${categoryDotClass(cat)}`}
                            aria-hidden
                          />
                        ))}
                      </div>
                    ) : null}

                    {cellAmount ? (
                      <span
                        className={`sensitive-num mt-0.5 max-w-full truncate text-[9px] font-extrabold leading-tight tabular-nums ${cellAmount.cls}`}
                      >
                        {cellAmount.text}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>

            {/* Legend */}
            <div className="mt-2.5 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-t border-line pt-2 text-[10px] font-bold text-muted">
              {(
                [
                  ["debt_payment", "대출"],
                  ["deposit_payment", "예적금"],
                  ["custom", "세금·일정"],
                  ["maturity", "만기"],
                  ["dividend", "배당"],
                ] as const
              ).map(([cat, label]) => (
                <span key={cat} className="inline-flex items-center gap-1">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${categoryDotClass(cat)}`}
                    aria-hidden
                  />
                  <span>{label}</span>
                </span>
              ))}
            </div>
          </Card>

          {/* Selected Date Detail Panel */}
          <Card padding="none" overflow>
            <CardHeader
              title={formatKoreanDateHeader(selectedDate)}
              count={selectedDayEvents.length}
              right={
                selectedDate === todayIso ? (
                  <Badge tone="brand">오늘</Badge>
                ) : undefined
              }
            />
            {selectedDayEvents.length > 0 ? (
              <div>
                {selectedDayEvents.map((ev) => (
                  <EventCardRow
                    key={ev.id}
                    ev={ev}
                    onActionDone={(msg) => setToast(msg)}
                  />
                ))}
              </div>
            ) : (
              <div className="px-4 py-6 text-center">
                <p className="text-sm text-muted">
                  이 날은 예정된 금융 일정이 없습니다.
                </p>
                <button
                  type="button"
                  onClick={() => setShowAddForm(true)}
                  className="mt-2.5 inline-flex items-center gap-1 rounded-xl bg-brand-soft px-3 py-1.5 text-xs font-extrabold text-brand-dark press-card"
                >
                  <IconPlus size={13} />
                  <span>이 날짜에 일정 추가</span>
                </button>
                {activeDatesInMonth.length > 0 ? (
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5">
                    <span className="w-full text-[11px] font-bold text-muted">
                      {month}월 일정이 있는 날
                    </span>
                    {activeDatesInMonth.slice(0, 8).map((d) => {
                      const dayNum = Number(d.slice(8, 10));
                      return (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setSelectedDate(d)}
                          className="rounded-full bg-surface-subtle px-2.5 py-1 text-xs font-bold text-ink ring-1 ring-line press-card hover:bg-canvas tabular-nums"
                        >
                          {dayNum}일
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            )}
          </Card>
        </>
      ) : (
        /* Upcoming 90-day timeline view */
        <div className="space-y-3">
          {upcomingGroups.length > 0 ? (
            upcomingGroups.map((group) => (
              <Card key={group.title} padding="none" overflow>
                <CardHeader title={group.title} count={group.items.length} />
                <div>
                  {group.items.map((ev) => (
                    <EventCardRow
                      key={ev.id}
                      ev={ev}
                      showDateBadge
                      onActionDone={(msg) => setToast(msg)}
                    />
                  ))}
                </div>
              </Card>
            ))
          ) : (
            <EmptyState
              message="향후 90일 내 예정된 금융 일정이 없습니다. 대출·적금 납입일이나 세금(재산세 등) 일정을 등록해 보세요."
              actionLabel="예적금·부채 기록"
              actionHref="/record?tab=deposit"
            />
          )}
        </div>
      )}

      <p className="px-1 text-center text-[11px] leading-relaxed text-muted">
        대출 납부 예정 카드에서 <strong className="text-ink">납부 완료 기록</strong>을
        누르면 잔금 차감과 이력이 한 번에 반영됩니다.
        {category !== "all"
          ? ` 현재 '${CALENDAR_CATEGORY_KO[category]}' 필터가 적용 중입니다.`
          : ""}
      </p>
    </div>
  );
}
