"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { markNavStart } from "@/components/navBusy";
import { IconSparkles } from "@/components/ui/Icons";

function buildChatHref(pathname: string): string {
  if (!pathname || pathname === "/") return "/chat";
  const params = new URLSearchParams();
  params.set("from", pathname);
  const holdingMatch = /^\/holdings\/([^/]+)$/.exec(pathname);
  if (holdingMatch) {
    try {
      params.set("ticker", decodeURIComponent(holdingMatch[1]));
    } catch {
      params.set("ticker", holdingMatch[1]);
    }
  }
  return `/chat?${params.toString()}`;
}

/** Floating AI chat entry carrying current page context to /chat. */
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
      href={buildChatHref(pathname)}
      prefetch
      onClick={() => markNavStart()}
      className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] right-4 z-40 flex h-11 items-center gap-1.5 rounded-full bg-brand px-3.5 text-xs font-extrabold text-white shadow-float press-icon"
      aria-label="AI 자산 챗"
    >
      <IconSparkles size={15} />
      <span>AI</span>
    </Link>
  );
}
