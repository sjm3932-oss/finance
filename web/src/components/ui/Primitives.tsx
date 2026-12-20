import Link from "next/link";
import type { ReactNode } from "react";
import { fmtMoney } from "@/lib/money";
import { OWNERSHIP_KO } from "@/lib/portfolio";
import { IconChevronRight } from "@/components/ui/Icons";

const CARD_PADDING = {
  none: "",
  sm: "p-3.5",
  md: "p-4",
  lg: "p-5",
} as const;

export function Card({
  children,
  padding = "md",
  overflow = false,
  className = "",
}: {
  children: ReactNode;
  padding?: keyof typeof CARD_PADDING;
  overflow?: boolean;
  className?: string;
}) {
  return (
    <section
      className={`rounded-2xl border border-line bg-surface shadow-soft ${
        overflow ? "overflow-hidden" : ""
      } ${CARD_PADDING[padding]} ${className}`}
    >
      {children}
    </section>
  );
}

export function PageIntro({
  subtitle,
  breadcrumb,
  action,
}: {
  subtitle?: ReactNode;
  breadcrumb?: { label: string; href: string; current: string };
  action?: { label: string; href: string; tone?: "brand" | "subtle" };
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        {breadcrumb ? (
          <p className="mb-0.5 text-[11px] font-bold text-muted">
            <Link href={breadcrumb.href} prefetch className="text-brand hover:underline">
              {breadcrumb.label}
            </Link>{" "}
            / {breadcrumb.current}
          </p>
        ) : null}
        {subtitle ? (
          <p className="text-xs leading-relaxed text-muted">{subtitle}</p>
        ) : null}
      </div>
      {action ? (
        <Link
          href={action.href}
          prefetch
          className={`inline-flex shrink-0 items-center gap-0.5 rounded-xl px-3 py-1.5 text-xs font-extrabold press-card ${
            action.tone === "subtle"
              ? "bg-surface text-brand ring-1 ring-line hover:bg-surface-subtle"
              : "bg-brand text-white shadow-sm hover:bg-brand-dark"
          }`}
        >
          <span>{action.label}</span>
          {action.tone === "subtle" ? <IconChevronRight size={13} /> : null}
        </Link>
      ) : null}
    </div>
  );
}

type ActionLink = { label: string; href: string };

function isActionLink(
  action: ActionLink | ReactNode
): action is ActionLink {
  return (
    action !== null &&
    action !== undefined &&
    typeof action === "object" &&
    "href" in action &&
    "label" in action &&
    typeof (action as ActionLink).href === "string" &&
    typeof (action as ActionLink).label === "string"
  );
}

export function SectionHeader({
  title,
  count,
  subtitle,
  action,
  className = "",
}: {
  title: string;
  count?: number;
  subtitle?: string;
  action?: ActionLink | ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex items-end justify-between gap-2 ${className}`}>
      <div className="min-w-0">
        <div className="flex items-baseline gap-1.5">
          <h2 className="text-[15px] font-extrabold tracking-tight text-ink">
            {title}
          </h2>
          {count !== undefined ? (
            <span className="text-xs font-bold tabular-nums text-muted">
              {count}
            </span>
          ) : null}
        </div>
        {subtitle ? (
          <p className="mt-0.5 text-[11px] text-muted">{subtitle}</p>
        ) : null}
      </div>
      {isActionLink(action) ? (
        <Link
          href={action.href}
          prefetch
          className="inline-flex shrink-0 items-center gap-0.5 text-xs font-bold text-brand hover:underline"
        >
          <span>{action.label}</span>
          <IconChevronRight size={13} />
        </Link>
      ) : (
        action ?? null
      )}
    </div>
  );
}

export function CardHeader({
  title,
  count,
  right,
}: {
  title: string;
  count?: number;
  right?: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
      <div className="flex items-baseline gap-1.5">
        <h2 className="text-[15px] font-extrabold tracking-tight text-ink">
          {title}
        </h2>
        {count !== undefined ? (
          <span className="text-xs font-bold tabular-nums text-muted">
            {count}
          </span>
        ) : null}
      </div>
      {right ? <div className="shrink-0">{right}</div> : null}
    </div>
  );
}

export function MetricTile({
  label,
  value,
  sub,
  href,
  className = "",
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  href?: string;
  className?: string;
}) {
  const inner = (
    <>
      <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-muted">
        <span className="truncate">{label}</span>
        {href ? (
          <IconChevronRight size={13} className="shrink-0 opacity-60" />
        ) : null}
      </div>
      <div className="mt-1">{value}</div>
      {sub ? <div className="mt-0.5 text-[11px] text-muted">{sub}</div> : null}
    </>
  );

  if (href) {
    return (
      <Link
        href={href}
        prefetch
        className={`block rounded-xl bg-surface-subtle px-3 py-2.5 press-card hover:bg-canvas ${className}`}
      >
        {inner}
      </Link>
    );
  }
  return (
    <div className={`rounded-xl bg-surface-subtle px-3 py-2.5 ${className}`}>
      {inner}
    </div>
  );
}

export function MoneyAmount({
  amount,
  currency,
  className = "text-sm",
  prefix = "",
  tone = "ink",
}: {
  amount: number | null | undefined;
  currency?: string | null;
  className?: string;
  prefix?: string;
  tone?: "ink" | "muted" | "brand" | "down" | "up";
}) {
  const toneClass =
    tone === "brand"
      ? "text-brand"
      : tone === "down"
        ? "text-down"
        : tone === "up"
          ? "text-up"
          : tone === "muted"
            ? "text-muted"
            : "text-ink";

  if (amount === null || amount === undefined || Number.isNaN(Number(amount))) {
    return (
      <span className={`font-extrabold tracking-tight tabular-nums ${toneClass} ${className}`}>
        —
      </span>
    );
  }
  return (
    <span
      className={`sensitive-num font-extrabold tracking-tight tabular-nums ${toneClass} ${className}`}
    >
      {prefix}
      {fmtMoney(Number(amount), currency)}
    </span>
  );
}

const BADGE_TONES = {
  neutral: "bg-surface-subtle text-muted ring-1 ring-line",
  brand: "bg-brand-soft text-brand-dark",
  up: "bg-up-soft text-up",
  down: "bg-down-soft text-down",
  warn: "bg-warn-soft text-warn",
} as const;

export function Badge({
  children,
  tone = "neutral",
  className = "",
}: {
  children: ReactNode;
  tone?: keyof typeof BADGE_TONES;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-[10px] font-extrabold leading-tight ${BADGE_TONES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function OwnerBadge({ ownership }: { ownership?: string | null }) {
  const key = ownership || "joint";
  const label = OWNERSHIP_KO[key] || key;
  const cls =
    key === "mine"
      ? "bg-owner-mine-soft text-owner-mine"
      : key === "spouse"
        ? "bg-owner-spouse-soft text-owner-spouse"
        : "bg-owner-joint-soft text-brand-dark";

  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-extrabold leading-tight ${cls}`}
    >
      <span
        className="h-1.5 w-1.5 rounded-full"
        style={{
          background:
            key === "mine"
              ? "var(--owner-mine)"
              : key === "spouse"
                ? "var(--owner-spouse)"
                : "var(--owner-joint)",
        }}
        aria-hidden
      />
      {label}
    </span>
  );
}

export function EmptyState({
  message,
  actionLabel,
  actionHref,
  compact = false,
}: {
  message: string;
  actionLabel?: string;
  actionHref?: string;
  compact?: boolean;
}) {
  return (
    <div
      className={`rounded-2xl border border-dashed border-line bg-surface text-center ${
        compact ? "px-4 py-6" : "px-4 py-9"
      }`}
    >
      <p className="text-sm text-muted">{message}</p>
      {actionLabel && actionHref ? (
        <Link
          href={actionHref}
          prefetch
          className="mt-3 inline-flex items-center gap-0.5 rounded-xl bg-brand-soft px-3.5 py-2 text-xs font-extrabold text-brand-dark press-card"
        >
          <span>{actionLabel}</span>
          <IconChevronRight size={13} />
        </Link>
      ) : null}
    </div>
  );
}

const STATUS_TONES = {
  success: "bg-brand-soft text-brand-dark",
  error: "bg-up-soft text-up",
  warn: "bg-warn-soft text-warn",
  info: "bg-down-soft text-down",
} as const;

export function StatusBanner({
  tone,
  children,
  className = "",
}: {
  tone: keyof typeof STATUS_TONES;
  children: ReactNode;
  className?: string;
}) {
  return (
    <p
      role="status"
      className={`rounded-xl px-3 py-2 text-sm font-semibold ${STATUS_TONES[tone]} ${className}`}
    >
      {children}
    </p>
  );
}

export function filterChipClass(
  active: boolean,
  variant: "brand" | "ink" = "brand"
) {
  if (active) {
    return variant === "ink"
      ? "bg-ink text-surface shadow-sm"
      : "bg-brand text-white shadow-sm";
  }
  return "bg-surface text-muted ring-1 ring-line hover:text-ink";
}

export function SegmentedNav({
  items,
  label,
  scrollable = false,
}: {
  items: { id: string; label: string; href: string; active: boolean }[];
  label: string;
  scrollable?: boolean;
}) {
  if (scrollable) {
    return (
      <div
        className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 no-scrollbar"
        role="tablist"
        aria-label={label}
      >
        {items.map((item) => (
          <Link
            key={item.id}
            href={item.href}
            prefetch
            role="tab"
            aria-selected={item.active}
            className={`inline-flex min-h-9 shrink-0 items-center rounded-full px-3.5 py-1.5 text-xs font-bold transition press-card ${filterChipClass(
              item.active
            )}`}
          >
            {item.label}
          </Link>
        ))}
      </div>
    );
  }

  return (
    <div
      className="grid gap-1 rounded-xl bg-surface p-1 ring-1 ring-line"
      style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
      role="tablist"
      aria-label={label}
    >
      {items.map((item) => (
        <Link
          key={item.id}
          href={item.href}
          prefetch
          role="tab"
          aria-selected={item.active}
          className={`flex min-h-8 items-center justify-center rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
            item.active
              ? "bg-brand text-white shadow-sm"
              : "text-muted hover:text-ink"
          }`}
        >
          {item.label}
        </Link>
      ))}
    </div>
  );
}
