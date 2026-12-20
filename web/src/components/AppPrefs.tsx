"use client";

import { useEffect, useState } from "react";
import { IconEye, IconEyeOff, IconMoon, IconSun } from "@/components/ui/Icons";

export function HeaderPrefButtons() {
  const [dark, setDark] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const d = document.documentElement;
    setDark(d.classList.contains("dark"));
    setPrivacy(d.dataset.privacy === "1");
    setReady(true);
  }, []);

  function togglePrivacy() {
    const next = !privacy;
    setPrivacy(next);
    const d = document.documentElement;
    if (next) {
      d.dataset.privacy = "1";
      try {
        localStorage.setItem("cwm-privacy", "1");
      } catch {
        // ignore storage errors
      }
    } else {
      delete d.dataset.privacy;
      try {
        localStorage.setItem("cwm-privacy", "0");
      } catch {
        // ignore storage errors
      }
    }
  }

  function toggleTheme() {
    const next = !dark;
    setDark(next);
    const d = document.documentElement;
    d.classList.toggle("dark", next);
    try {
      localStorage.setItem("cwm-theme", next ? "dark" : "light");
    } catch {
      // ignore storage errors
    }
  }

  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        onClick={togglePrivacy}
        aria-pressed={privacy}
        aria-label={privacy ? "금액 표시하기" : "금액 숨기기"}
        title={privacy ? "금액 표시" : "금액 숨기기"}
        className={`flex h-9 w-9 items-center justify-center rounded-full border press-icon ${
          ready && privacy
            ? "border-brand/40 bg-brand-soft text-brand-dark"
            : "border-line bg-surface text-muted hover:text-ink"
        }`}
      >
        {ready && privacy ? <IconEyeOff size={17} /> : <IconEye size={17} />}
      </button>
      <button
        type="button"
        onClick={toggleTheme}
        aria-pressed={dark}
        aria-label={dark ? "라이트 모드로 전환" : "다크 모드로 전환"}
        title={dark ? "라이트 모드" : "다크 모드"}
        className="flex h-9 w-9 items-center justify-center rounded-full border border-line bg-surface text-muted hover:text-ink press-icon"
      >
        {ready && dark ? <IconSun size={17} /> : <IconMoon size={17} />}
      </button>
    </div>
  );
}
