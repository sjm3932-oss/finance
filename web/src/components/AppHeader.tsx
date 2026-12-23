"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { HeaderPrefButtons } from "@/components/AppPrefs";
import { NavBusyBar, markNavStart } from "@/components/navBusy";
import { IconBack, IconPlus } from "@/components/ui/Icons";

function pageTitleFor(pathname: string): string | null {
  if (pathname === "/") return null;
  if (pathname === "/holdings") return "보유 종목";
  if (pathname.startsWith("/holdings/")) return "종목 상세";
  if (pathname.startsWith("/more/debts")) return "부채";
  if (pathname.startsWith("/more/net-worth")) return "순자산";
  if (pathname.startsWith("/more/deposits")) return "예적금";
  if (pathname.startsWith("/more/other-assets")) return "기타자산";
  if (pathname === "/more") return "더보기";
  if (pathname.startsWith("/calendar")) return "자산 캘린더";
  if (pathname.startsWith("/pnl")) return "손익";
  if (pathname.startsWith("/record")) return "기록하기";
  if (pathname.startsWith("/ocr/review")) return "OCR 검토";
  if (pathname.startsWith("/ocr")) return "스크린샷 OCR";
  if (pathname.startsWith("/chat")) return "자산 챗";
  return null;
}

export function AppHeader({ name }: { name: string }) {
  const pathname = usePathname();
  const router = useRouter();
  const showBack = pathname !== "/";
  const title = pageTitleFor(pathname);
  const isChat = pathname.startsWith("/chat");
  const showQuickRecord = !pathname.startsWith("/record") && !isChat;

  function goBack() {
    markNavStart();
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
      return;
    }
    router.push("/");
  }

  return (
    <header
      className="sticky top-0 z-30 border-b border-line bg-canvas/90 backdrop-blur-md"
      style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
    >
      <div className="relative flex items-center justify-between gap-2 px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          {showBack ? (
            <button
              type="button"
              onClick={goBack}
              aria-label="이전 화면"
              className="-ml-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-ink press-icon active:bg-line/60"
            >
              <IconBack size={20} />
            </button>
          ) : (
            <Link
              href="/"
              onClick={() => markNavStart()}
              aria-label="부자뚱 홈"
              className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-[11px] bg-black shadow-sm ring-1 ring-black/10 dark:ring-white/15 press-icon"
            >
              <Image
                src="/logo.png"
                alt="부자뚱 로고"
                width={36}
                height={36}
                priority
                className="h-full w-full object-cover"
              />
            </Link>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <Link
                href="/"
                onClick={() => markNavStart()}
                className="text-[11px] font-extrabold tracking-wide text-brand"
              >
                부자뚱
              </Link>
              {title ? (
                <span className="text-[11px] font-medium text-muted">· {name}</span>
              ) : null}
            </div>
            <p className="truncate text-[15px] font-extrabold tracking-tight text-ink">
              {title || `${name} 님`}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <HeaderPrefButtons />
          {isChat ? (
            <button
              type="button"
              onClick={() => {
                window.dispatchEvent(new CustomEvent("bujattung:new-chat"));
              }}
              aria-label="새 대화 시작"
              title="새 대화"
              className="flex h-9 items-center gap-1 rounded-full bg-brand px-3 text-xs font-extrabold text-white shadow-sm press-icon"
            >
              <IconPlus size={14} />
              <span>새 대화</span>
            </button>
          ) : null}
          {showQuickRecord ? (
            <Link
              href="/record"
              prefetch
              onClick={() => markNavStart()}
              aria-label="빠른 기록"
              title="기록하기"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-brand text-white shadow-sm press-icon"
            >
              <IconPlus size={18} />
            </Link>
          ) : null}
        </div>
        <NavBusyBar />
      </div>
    </header>
  );
}
