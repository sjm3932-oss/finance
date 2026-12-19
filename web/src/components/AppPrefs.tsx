"use client";

import { useEffect, useState } from "react";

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
        className={`flex h-9 w-9 touch-manipulation items-center justify-center rounded-full border transition active:scale-90 ${
          ready && privacy
            ? "border-brand/40 bg-brand-soft text-brand-dark"
            : "border-line bg-surface text-muted hover:text-ink"
        }`}
      >
        {ready && privacy ? (
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden>
            <path
              d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.2A10.7 10.7 0 0 1 12 5c5.5 0 9.5 4.8 10 7-.3 1.1-1.3 2.8-3 4.3M6.6 6.6C4.2 8.2 2.6 10.5 2 12c.6 2.2 4.5 7 10 7 1.6 0 3.1-.4 4.4-1"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        ) : (
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden>
            <path
              d="M2 12s3.8-7 10-7 10 7 10 7-3.8 7-10 7-10-7-10-7Z"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="12" cy="12" r="2.8" stroke="currentColor" strokeWidth="1.9" />
          </svg>
        )}
      </button>
      <button
        type="button"
        onClick={toggleTheme}
        aria-pressed={dark}
        aria-label={dark ? "라이트 모드로 전환" : "다크 모드로 전환"}
        title={dark ? "라이트 모드" : "다크 모드"}
        className="flex h-9 w-9 touch-manipulation items-center justify-center rounded-full border border-line bg-surface text-muted transition hover:text-ink active:scale-90"
      >
        {ready && dark ? (
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden>
            <circle cx="12" cy="12" r="4" stroke="currentColor" strokeWidth="1.9" />
            <path
              d="M12 3v2M12 19v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M3 12h2M19 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
            />
          </svg>
        ) : (
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden>
            <path
              d="M20.3 14.5A8.5 8.5 0 0 1 9.5 3.7a8.5 8.5 0 1 0 10.8 10.8Z"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )}
      </button>
    </div>
  );
}
