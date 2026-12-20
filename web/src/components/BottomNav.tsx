"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  useEffect,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import { markNavStart } from "@/components/navBusy";
import {
  IconBack,
  IconCamera,
  IconDebt,
  IconEdit,
  IconGrid,
  IconHoldings,
  IconHome,
  IconMenu,
  IconPie,
  IconPnl,
  IconTax,
  type IconProps,
} from "@/components/ui/Icons";

function isDebtSection(pathname: string) {
  return pathname.startsWith("/more/debts");
}

function isNetWorthSection(pathname: string) {
  return (
    pathname.startsWith("/more/net-worth") ||
    pathname.startsWith("/more/deposits") ||
    pathname.startsWith("/more/other-assets")
  );
}

const MAIN_ITEMS: {
  href: string;
  label: string;
  opensMore?: boolean;
  match: (p: string) => boolean;
  icon: ComponentType<IconProps>;
}[] = [
  { href: "/", label: "홈", match: (p) => p === "/", icon: IconHome },
  {
    href: "/holdings",
    label: "보유",
    match: (p) => p.startsWith("/holdings"),
    icon: IconHoldings,
  },
  {
    href: "/more/debts",
    label: "부채",
    match: isDebtSection,
    icon: IconDebt,
  },
  {
    href: "/more/net-worth",
    label: "순자산",
    match: isNetWorthSection,
    icon: IconPie,
  },
  {
    href: "/more",
    label: "더보기",
    opensMore: true,
    match: () => false,
    icon: IconMenu,
  },
];

/** Toss-style 2nd-level strip for 더보기 only. */
const MORE_ITEMS: {
  href: string;
  label: string;
  match: (p: string) => boolean;
  icon: ComponentType<IconProps>;
}[] = [
  { href: "/more", label: "전체", match: (p) => p === "/more", icon: IconGrid },
  { href: "/pnl", label: "손익", match: (p) => p.startsWith("/pnl"), icon: IconPnl },
  {
    href: "/record",
    label: "기록",
    match: (p) => p.startsWith("/record"),
    icon: IconEdit,
  },
  { href: "/ocr", label: "OCR", match: (p) => p.startsWith("/ocr"), icon: IconCamera },
  {
    href: "/more/tax",
    label: "세금",
    match: (p) => p.startsWith("/more/tax"),
    icon: IconTax,
  },
];

function isMoreSection(pathname: string) {
  if (isNetWorthSection(pathname) || isDebtSection(pathname)) return false;
  return (
    pathname === "/more" ||
    pathname.startsWith("/more/") ||
    pathname.startsWith("/pnl") ||
    pathname.startsWith("/record") ||
    pathname.startsWith("/ocr")
  );
}

function PillShell({
  label,
  leading,
  children,
}: {
  label: string;
  leading?: ReactNode;
  children: ReactNode;
}) {
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 px-3"
      style={{ paddingBottom: "max(0.65rem, env(safe-area-inset-bottom))" }}
      aria-label={label}
    >
      <div className="mx-auto flex max-w-lg items-center gap-1 rounded-full border border-line bg-surface/95 px-1.5 py-1.5 shadow-float backdrop-blur-md">
        {leading}
        <div className="flex min-w-0 flex-1 items-stretch justify-between px-0.5">
          {children}
        </div>
      </div>
    </nav>
  );
}

function NavItem({
  href,
  label,
  active,
  pressed,
  icon: Icon,
  onClick,
}: {
  href: string;
  label: string;
  active: boolean;
  pressed?: boolean;
  icon: ComponentType<IconProps>;
  onClick?: () => void;
}) {
  const lit = active || !!pressed;
  return (
    <Link
      href={href}
      prefetch
      onClick={() => {
        markNavStart();
        onClick?.();
      }}
      className={`flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl py-1 press-icon ${
        lit ? "text-brand" : "text-muted"
      } ${pressed && !active ? "opacity-90" : ""}`}
    >
      <Icon active={lit} size={20} />
      <span className="truncate text-[10px] font-bold tracking-tight">{label}</span>
    </Link>
  );
}

export function BottomNav() {
  const pathname = usePathname();
  const router = useRouter();
  /** After ←, show main tabs even if still on a more-section URL briefly. */
  const [forceMain, setForceMain] = useState(false);
  const [pressedHref, setPressedHref] = useState<string | null>(null);

  useEffect(() => {
    if (!isMoreSection(pathname)) setForceMain(false);
    setPressedHref(null);
  }, [pathname]);

  if (pathname.startsWith("/chat") || pathname.startsWith("/login")) {
    return null;
  }

  const showMoreMenu = isMoreSection(pathname) && !forceMain;

  if (showMoreMenu) {
    return (
      <PillShell
        label="더보기 하위 메뉴"
        leading={
          <button
            type="button"
            onClick={() => {
              markNavStart();
              setForceMain(true);
              router.push("/");
            }}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface-subtle text-ink press-icon"
            aria-label="주메뉴로 돌아가기"
          >
            <IconBack size={18} />
          </button>
        }
      >
        {MORE_ITEMS.map((item) => (
          <NavItem
            key={item.href}
            href={item.href}
            label={item.label}
            active={item.match(pathname)}
            pressed={pressedHref === item.href}
            icon={item.icon}
            onClick={() => {
              setPressedHref(item.href);
              setForceMain(false);
            }}
          />
        ))}
      </PillShell>
    );
  }

  return (
    <PillShell label="주메뉴">
      {MAIN_ITEMS.map((item) => (
        <NavItem
          key={item.href}
          href={item.href}
          label={item.label}
          active={item.match(pathname)}
          pressed={pressedHref === item.href}
          icon={item.icon}
          onClick={() => {
            setPressedHref(item.href);
            if (item.opensMore) setForceMain(false);
          }}
        />
      ))}
    </PillShell>
  );
}
