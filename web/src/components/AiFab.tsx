"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { markNavStart } from "@/components/navBusy";
import { IconSparkles } from "@/components/ui/Icons";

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
      className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] right-4 z-40 flex h-11 items-center gap-1.5 rounded-full bg-brand px-3.5 text-xs font-extrabold text-white shadow-float press-icon"
      aria-label="AI 채팅"
    >
      <IconSparkles size={15} />
      <span>AI</span>
    </Link>
  );
}
