"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useTransition, type ReactNode } from "react";
import {
  analyzeHoldingsAdvice,
  buildAiHoldingsReviewPrompt,
  type AdvisorInsight,
  type ExposureBucketKey,
} from "@/lib/holdings-advisor";
import { invokeEdge } from "@/lib/edge";
import { fmtCompactKrw } from "@/lib/money";
import type { AccountRow, LiveHolding } from "@/lib/portfolio";
import {
  Badge,
  Card,
  IconChevronDown,
  IconChevronRight,
  IconSparkles,
  StatusBanner,
} from "@/components/ui";

function insightBadgeTone(
  tone: AdvisorInsight["tone"]
): "brand" | "warn" | "up" | "neutral" {
  switch (tone) {
    case "good":
      return "brand";
    case "caution":
      return "warn";
    case "warn":
      return "up";
    default:
      return "neutral";
  }
}

function renderInlineBold(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={i} className="font-extrabold text-ink">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return part;
  });
}

function ReviewMarkdown({ content }: { content: string }) {
  const lines = content.split("\n");
  return (
    <div className="space-y-1.5 text-xs leading-relaxed text-ink">
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={idx} className="h-0.5" />;
        if (/^[-•*]\s+/.test(trimmed)) {
          return (
            <div key={idx} className="flex items-start gap-1.5">
              <span className="mt-0.5 text-brand" aria-hidden>
                •
              </span>
              <span className="flex-1">
                {renderInlineBold(trimmed.replace(/^[-•*]\s+/, ""))}
              </span>
            </div>
          );
        }
        if (/^\d+[.)]\s+/.test(trimmed)) {
          const m = /^(\d+[.)])\s+(.*)$/.exec(trimmed);
          if (m) {
            return (
              <div key={idx} className="flex items-start gap-1.5">
                <span className="shrink-0 font-extrabold text-brand tabular-nums">
                  {m[1]}
                </span>
                <span className="flex-1">{renderInlineBold(m[2])}</span>
              </div>
            );
          }
        }
        if (trimmed.startsWith("근거:")) {
          return (
            <p key={idx} className="pt-1 text-[11px] text-muted">
              {renderInlineBold(trimmed)}
            </p>
          );
        }
        return <p key={idx}>{renderInlineBold(trimmed)}</p>;
      })}
    </div>
  );
}

export function HoldingsAdvisorCard({
  live,
  accounts,
  scopeLabel,
}: {
  live: LiveHolding[];
  accounts: AccountRow[];
  scopeLabel: string;
}) {
  const report = useMemo(
    () => analyzeHoldingsAdvice(live, accounts),
    [live, accounts]
  );

  const [expanded, setExpanded] = useState(true);
  const [selectedBucket, setSelectedBucket] = useState<ExposureBucketKey | null>(
    null
  );
  const [aiPending, startAi] = useTransition();
  const [aiReply, setAiReply] = useState<string | null>(null);
  const [aiFollowups, setAiFollowups] = useState<string[]>([]);
  const [aiError, setAiError] = useState<string | null>(null);

  // Reset AI review when scope changes so stale advice isn't shown for a different filter
  useEffect(() => {
    setAiReply(null);
    setAiFollowups([]);
    setAiError(null);
    setSelectedBucket(null);
  }, [scopeLabel]);

  if (report.totalValueKrw <= 0) {
    return null;
  }

  const activeBuckets = report.buckets.filter((b) => b.valueKrw > 0);
  const pickedBucket = selectedBucket
    ? activeBuckets.find((b) => b.key === selectedBucket) || null
    : null;

  function runAiReview() {
    setAiError(null);
    const prompt = buildAiHoldingsReviewPrompt(report, scopeLabel);
    startAi(async () => {
      try {
        const res = await invokeEdge<{
          reply: string;
          followups?: string[];
        }>("wealth-chat", {
          message: prompt,
          history: [],
          light: true,
          skip_log: true,
        });
        setAiReply(res.reply);
        setAiFollowups(res.followups || []);
      } catch (e) {
        setAiError(
          e instanceof Error
            ? e.message
            : "AI 종목 리뷰를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요."
        );
      }
    });
  }

  return (
    <Card padding="md" className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
        >
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h2 className="text-[14px] font-extrabold tracking-tight text-ink">
                보유 종목 구성 · 조언
              </h2>
              <Badge tone="neutral">{scopeLabel}</Badge>
            </div>
            <p className="mt-0.5 text-[11px] text-muted tabular-nums">
              ETF {report.etfPct.toFixed(0)}% · 개별주{" "}
              {report.singleStockPct.toFixed(0)}% · 미국 연계{" "}
              {report.usExposurePct.toFixed(0)}%
            </p>
          </div>
          <IconChevronDown
            size={15}
            className={`ml-auto shrink-0 text-muted transition-transform ${
              expanded ? "rotate-180" : ""
            }`}
          />
        </button>
      </div>

      {expanded ? (
        <div className="space-y-3">
          {/* Exposure stacked bar */}
          <div className="space-y-2">
            <div
              className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-surface-subtle"
              role="img"
              aria-label={activeBuckets
                .map((b) => `${b.shortLabel} ${b.pct.toFixed(0)}%`)
                .join(", ")}
            >
              {activeBuckets.map((b) => (
                <div
                  key={b.key}
                  style={{
                    width: `${Math.max(b.pct, 2)}%`,
                    background: b.color,
                  }}
                  className="h-full first:rounded-l-full last:rounded-r-full"
                />
              ))}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {activeBuckets.map((b) => {
                const active = selectedBucket === b.key;
                return (
                  <button
                    key={b.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      setSelectedBucket(active ? null : b.key)
                    }
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold transition press-card ${
                      active
                        ? "bg-ink text-surface shadow-sm"
                        : "bg-surface-subtle text-muted ring-1 ring-line hover:text-ink"
                    }`}
                  >
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ background: active ? "#ffffff" : b.color }}
                      aria-hidden
                    />
                    <span>{b.shortLabel}</span>
                    <span
                      className={`tabular-nums ${
                        active ? "text-surface" : "text-ink"
                      }`}
                    >
                      {b.pct.toFixed(0)}%
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Expandable bucket member drilldown */}
            {pickedBucket ? (
              <div className="rounded-xl bg-surface-subtle px-3 py-2.5">
                <div className="flex items-center justify-between text-[11px] font-bold text-muted">
                  <span>
                    {pickedBucket.label} ({pickedBucket.count}종목)
                  </span>
                  <span className="sensitive-num text-ink tabular-nums">
                    {fmtCompactKrw(pickedBucket.valueKrw)}원 (
                    {pickedBucket.pct.toFixed(1)}%)
                  </span>
                </div>
                <div className="mt-1.5 space-y-1">
                  {pickedBucket.items.slice(0, 6).map((item) => (
                    <Link
                      key={item.ticker}
                      href={`/holdings/${encodeURIComponent(item.ticker)}`}
                      prefetch
                      className="flex items-center justify-between gap-2 rounded-lg py-0.5 text-xs hover:underline"
                    >
                      <span className="truncate font-semibold text-ink">
                        {item.name}
                      </span>
                      <span className="sensitive-num shrink-0 font-bold tabular-nums text-muted">
                        {item.pct.toFixed(1)}% · {fmtCompactKrw(item.valueKrw)}원
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          {/* Automatic structural insights */}
          {report.insights.length > 0 ? (
            <div className="space-y-2 border-t border-line pt-3">
              {report.insights.map((ins) => (
                <div
                  key={ins.id}
                  className="rounded-xl bg-surface-subtle px-3 py-2.5"
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={insightBadgeTone(ins.tone)}>{ins.tag}</Badge>
                    <span className="text-xs font-extrabold tracking-tight text-ink">
                      {ins.title}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-muted">
                    {ins.detail}
                  </p>
                </div>
              ))}
            </div>
          ) : null}

          {/* On-demand AI Holdings Review */}
          <div className="border-t border-line pt-3">
            {!aiReply ? (
              <button
                type="button"
                disabled={aiPending}
                onClick={runAiReview}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-brand-soft px-3.5 py-2.5 text-xs font-extrabold text-brand-dark transition hover:opacity-90 press-card disabled:opacity-60"
              >
                <IconSparkles size={14} />
                <span>
                  {aiPending
                    ? "보유 종목 구성 분석 중…"
                    : "AI 보유 종목 리뷰 받기"}
                </span>
              </button>
            ) : (
              <div className="space-y-2.5 rounded-xl border border-brand/25 bg-brand-soft/30 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 text-xs font-extrabold text-brand-dark">
                    <IconSparkles size={13} />
                    <span>AI 보유 종목 리뷰</span>
                  </span>
                  <button
                    type="button"
                    disabled={aiPending}
                    onClick={runAiReview}
                    className="text-[11px] font-bold text-muted hover:text-ink disabled:opacity-50"
                  >
                    {aiPending ? "분석 중…" : "다시 분석"}
                  </button>
                </div>

                <ReviewMarkdown content={aiReply} />

                {aiFollowups.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {aiFollowups.map((q) => (
                      <Link
                        key={q}
                        href={`/chat?q=${encodeURIComponent(q)}`}
                        prefetch
                        className="rounded-full bg-surface px-2.5 py-1 text-[11px] font-bold text-ink ring-1 ring-line transition hover:border-brand hover:text-brand press-card"
                      >
                        {q}
                      </Link>
                    ))}
                  </div>
                ) : null}

                <div className="flex justify-end pt-0.5">
                  <Link
                    href="/chat"
                    prefetch
                    className="inline-flex items-center gap-0.5 text-[11px] font-extrabold text-brand hover:underline"
                  >
                    <span>자산 챗에서 이어서 묻기</span>
                    <IconChevronRight size={12} />
                  </Link>
                </div>
              </div>
            )}

            {aiError ? (
              <div className="mt-2">
                <StatusBanner tone="error">{aiError}</StatusBanner>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </Card>
  );
}
