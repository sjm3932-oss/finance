"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { markNavStart } from "@/components/navBusy";

/** Floating AI chat entry — record lives under 더보기 / header +. */
export function AiFab() {
  const pathname = usePathname();
  if (
    pathname.startsWith("/chat") ||
    pathname.startsWith("/login") ||
    pathname.startsWith("/denied")
  ) {
    return null;
  }

  return (
    <Link
      href="/chat"
      prefetch
      onClick={() => markNavStart()}
      className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] right-4 z-40 flex h-11 touch-manipulation items-center gap-1.5 rounded-full bg-brand px-3.5 text-xs font-extrabold text-white shadow-lg shadow-brand/30 transition-transform active:scale-90"
      aria-label="AI 채팅"
    >
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden>
        <path
          d="M12 3l1.9 5.3L19 10.2l-5.1 1.9L12 17.4l-1.9-5.3L5 10.2l5.1-1.9L12 3Z"
          fill="currentColor"
        />
        <path
          d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16Z"
          fill="currentColor"
          opacity="0.85"
        />
      </svg>
      <span>AI</span>
    </Link>
  );
}
