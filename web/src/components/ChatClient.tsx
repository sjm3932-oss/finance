"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { invokeEdge } from "@/lib/edge";
import { executeAiRecord } from "@/lib/actions/ai-record";
import type { AiRecordDraft } from "@/lib/record";

type Source = { title: string; uri: string };
type Turn = {
  role: "user" | "model";
  content: string;
  sources?: Source[];
  followups?: string[];
  proposedRecords?: AiRecordDraft[];
};

type DraftStatus = {
  state: "idle" | "saving" | "saved" | "cancelled" | "error";
  message?: string;
};

const STARTER_PROMPTS = [
  "지금 우리 순자산 요약해줘",
  "이번 달 수익률 상위·하위 종목 알려줘",
  "하나은행 정기예금 1천만원 3.5% 등록해줘",
  "아파트 시세 8억 5천으로 수정해줘",
];

/** Lightweight zero-dependency inline markdown (**bold**, `code`). */
function renderInline(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={i} className="font-extrabold">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={i}
          className="rounded bg-canvas px-1 py-0.5 font-mono text-[12px]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return part;
  });
}

function ChatMarkdown({ content }: { content: string }) {
  const lines = content.split("\n");
  return (
    <div className="space-y-1.5">
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={idx} className="h-1" />;
        if (/^#{1,3}\s+/.test(trimmed)) {
          return (
            <p key={idx} className="pt-1 text-sm font-extrabold">
              {renderInline(trimmed.replace(/^#{1,3}\s+/, ""))}
            </p>
          );
        }
        if (/^[-•*]\s+/.test(trimmed)) {
          return (
            <div key={idx} className="flex items-start gap-1.5">
              <span className="mt-0.5 text-brand" aria-hidden>
                •
              </span>
              <span className="flex-1">
                {renderInline(trimmed.replace(/^[-•*]\s+/, ""))}
              </span>
            </div>
          );
        }
        if (/^\d+\.\s+/.test(trimmed)) {
          const m = /^(\d+\.)\s+(.*)$/.exec(trimmed);
          if (m) {
            return (
              <div key={idx} className="flex items-start gap-1.5">
                <span className="shrink-0 font-bold text-brand tabular-nums">
                  {m[1]}
                </span>
                <span className="flex-1">{renderInline(m[2])}</span>
              </div>
            );
          }
        }
        return <p key={idx}>{renderInline(line)}</p>;
      })}
    </div>
  );
}

export function ChatClient({
  initialTurns = [],
  speakerName = "회원",
  initialQuery = "",
}: {
  initialTurns?: Turn[];
  speakerName?: string;
  initialQuery?: string;
}) {
  const router = useRouter();
  const [turns, setTurns] = useState<Turn[]>(initialTurns);
  const [input, setInput] = useState(initialQuery);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [lightPending, setLightPending] = useState(false);
  const [draftStatus, setDraftStatus] = useState<Record<string, DraftStatus>>({});
  const endRef = useRef<HTMLDivElement>(null);
  const autoSentRef = useRef(false);

  useEffect(() => {
    const q = initialQuery.trim();
    if (!q || autoSentRef.current) return;
    autoSentRef.current = true;
    sendMessage(q, { light: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuery]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns, pending]);

  function sendMessage(raw: string, opts?: { light?: boolean }) {
    const message = raw.trim();
    if (!message || pending) return;
    setInput("");
    setError(null);
    const history = turns.map(({ role, content }) => ({ role, content }));
    const light = opts?.light === true || history.length > 0;
    setLightPending(light);
    setTurns((t) => [...t, { role: "user", content: message }]);

    start(async () => {
      try {
        const res = await invokeEdge<{
          reply: string;
          sources?: Source[];
          followups?: string[];
          proposed_records?: AiRecordDraft[];
        }>("wealth-chat", {
          message,
          history,
          light,
        });
        setTurns((t) => [
          ...t,
          {
            role: "model",
            content: res.reply,
            sources: res.sources || [],
            followups: res.followups || [],
            proposedRecords: res.proposed_records || [],
          },
        ]);
      } catch (e) {
        const msg = e instanceof Error ? e.message : "챗 실패";
        setError(
          /load failed/i.test(msg)
            ? "연결이 끊겼어요. 잠시 후 다시 보내거나, 아래 추천 질문으로 짧게 이어서 물어보세요."
            : msg
        );
        setTurns((t) => t.slice(0, -1));
        setInput(message);
      } finally {
        setLightPending(false);
      }
    });
  }

  async function saveDraft(draft: AiRecordDraft) {
    const cur = draftStatus[draft.draft_id]?.state;
    if (cur === "saving" || cur === "saved") return;

    setDraftStatus((prev) => ({
      ...prev,
      [draft.draft_id]: { state: "saving" },
    }));
    try {
      const res = await executeAiRecord(draft);
      if (res.ok) {
        setDraftStatus((prev) => ({
          ...prev,
          [draft.draft_id]: { state: "saved", message: res.message },
        }));
        router.refresh();
      } else {
        setDraftStatus((prev) => ({
          ...prev,
          [draft.draft_id]: { state: "error", message: res.message },
        }));
      }
    } catch (e) {
      setDraftStatus((prev) => ({
        ...prev,
        [draft.draft_id]: {
          state: "error",
          message: e instanceof Error ? e.message : "저장에 실패했습니다.",
        },
      }));
    }
  }

  async function saveAllDrafts(drafts: AiRecordDraft[]) {
    for (const d of drafts) {
      const st = draftStatus[d.draft_id]?.state;
      if (st !== "saved" && st !== "cancelled" && st !== "saving") {
        await saveDraft(d);
      }
    }
  }

  function cancelDraft(draftId: string) {
    setDraftStatus((prev) => ({
      ...prev,
      [draftId]: { state: "cancelled" },
    }));
  }

  function send() {
    sendMessage(input);
  }

  const last = turns[turns.length - 1];
  const followups =
    !pending && last?.role === "model" ? last.followups || [] : [];

  return (
    <div className="flex min-h-[calc(100dvh-8rem)] flex-col">
      <div className="flex-1 space-y-3 overflow-y-auto pb-3">
        {!turns.length ? (
          <div className="space-y-3 rounded-2xl border border-line bg-surface p-5 shadow-soft">
            <div>
              <p className="text-base font-extrabold tracking-tight text-ink">
                무엇을 도와드릴까요?
              </p>
              <p className="mt-1 text-xs text-muted">
                자산 현황을 물어보거나 말로 바로 예적금·부동산·매매를 기록할 수
                있어요.
              </p>
            </div>
            <div className="flex flex-col gap-2">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={pending}
                  onClick={() => sendMessage(prompt)}
                  className="flex items-center justify-between gap-2 rounded-xl border border-line bg-canvas/80 px-3.5 py-2.5 text-left text-xs font-bold text-ink transition active:scale-[0.98] hover:border-brand/50"
                >
                  <span>{prompt}</span>
                  <span className="text-brand" aria-hidden>
                    →
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {turns.map((t, i) => {
          const drafts = t.proposedRecords || [];
          const pendingDrafts = drafts.filter((d) => {
            const st = draftStatus[d.draft_id]?.state;
            return st !== "saved" && st !== "cancelled";
          });
          return (
            <div key={i} className="space-y-2">
              <div
                className={`rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                  t.role === "user"
                    ? "ml-8 bg-brand text-white"
                    : "mr-6 border border-line bg-surface text-ink"
                }`}
              >
                <div className="mb-1 text-[11px] font-bold opacity-70">
                  {t.role === "user" ? speakerName : "부자뚱"}
                </div>
                {t.role === "model" ? (
                  <ChatMarkdown content={t.content} />
                ) : (
                  <div className="whitespace-pre-wrap">{t.content}</div>
                )}
                {t.sources?.length ? (
                  <ul className="mt-3 space-y-1 border-t border-line/80 pt-2 text-[11px] text-muted">
                    {t.sources.slice(0, 3).map((s) => (
                      <li key={s.uri} className="truncate">
                        <a
                          href={s.uri}
                          target="_blank"
                          rel="noreferrer"
                          className="font-semibold text-brand underline-offset-2 hover:underline"
                        >
                          {s.title}
                        </a>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>

              {drafts.length ? (
                <div className="mr-4 space-y-2">
                  {pendingDrafts.length > 1 ? (
                    <div className="flex items-center justify-between px-1">
                      <span className="text-[11px] font-bold text-muted">
                        기록 초안 {drafts.length}건
                      </span>
                      <button
                        type="button"
                        onClick={() => saveAllDrafts(drafts)}
                        className="text-xs font-extrabold text-brand"
                      >
                        모두 저장
                      </button>
                    </div>
                  ) : null}

                  {drafts.map((d) => {
                    const st = draftStatus[d.draft_id] || { state: "idle" };
                    const isSaving = st.state === "saving";
                    const isSaved = st.state === "saved";
                    const isCancelled = st.state === "cancelled";

                    return (
                      <div
                        key={d.draft_id}
                        className={`rounded-2xl border bg-surface p-4 shadow-soft ${
                          d.destructive
                            ? "border-up/40"
                            : isSaved
                              ? "border-brand/40"
                              : "border-line"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`rounded-md px-2 py-0.5 text-[11px] font-extrabold ${
                              d.destructive
                                ? "bg-up-soft text-up"
                                : "bg-brand-soft text-brand-dark"
                            }`}
                          >
                            {d.badge}
                          </span>
                          {isSaved ? (
                            <span className="text-xs font-extrabold text-brand">
                              저장 완료
                            </span>
                          ) : isCancelled ? (
                            <span className="text-xs font-bold text-muted">
                              취소됨
                            </span>
                          ) : null}
                        </div>

                        <div className="mt-2 text-sm font-extrabold tracking-tight text-ink">
                          {d.title}
                        </div>

                        {d.details.length ? (
                          <dl className="mt-2.5 space-y-1 border-t border-line/80 pt-2.5 text-xs">
                            {d.details.map((row, idx) => (
                              <div
                                key={`${row.label}-${idx}`}
                                className="flex items-start justify-between gap-3"
                              >
                                <dt className="shrink-0 font-semibold text-muted">
                                  {row.label}
                                </dt>
                                <dd className="text-right font-bold text-ink tabular-nums">
                                  {row.value}
                                </dd>
                              </div>
                            ))}
                          </dl>
                        ) : null}

                        {st.state === "saved" && st.message ? (
                          <p className="mt-3 rounded-xl bg-brand-soft px-3 py-2 text-xs font-bold text-brand-dark">
                            {st.message}
                          </p>
                        ) : null}

                        {st.state === "error" && st.message ? (
                          <p className="mt-3 rounded-xl bg-up-soft px-3 py-2 text-xs font-bold text-up">
                            {st.message}
                          </p>
                        ) : null}

                        {!isSaved && !isCancelled ? (
                          <div className="mt-3 flex gap-2">
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={() => saveDraft(d)}
                              className={`flex-1 rounded-xl px-3 py-2.5 text-xs font-extrabold text-white transition active:scale-[0.98] disabled:opacity-60 ${
                                d.destructive ? "bg-up" : "bg-brand"
                              }`}
                            >
                              {isSaving
                                ? "반영 중…"
                                : d.destructive
                                  ? "삭제 확인"
                                  : "저장하기"}
                            </button>
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={() => cancelDraft(d.draft_id)}
                              className="rounded-xl border border-line bg-canvas px-3.5 py-2.5 text-xs font-bold text-muted transition active:scale-[0.98] disabled:opacity-60"
                            >
                              취소
                            </button>
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>
          );
        })}

        {followups.length ? (
          <div className="mr-6 space-y-2">
            <p className="px-1 text-[11px] font-bold text-muted">이어서 물어보기</p>
            <div className="flex flex-col gap-2">
              {followups.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={pending}
                  onClick={() => sendMessage(q, { light: true })}
                  className="rounded-2xl border border-brand/30 bg-brand-soft px-4 py-3 text-left text-sm font-semibold text-brand-dark transition-transform active:scale-[0.98] disabled:opacity-60"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {pending ? (
          <div className="mr-12 rounded-2xl border border-line bg-surface px-4 py-3">
            <div className="mb-1 text-[11px] font-bold text-muted">부자뚱</div>
            <div className="flex items-center gap-2 text-xs font-semibold text-brand">
              <span className="inline-flex gap-1" aria-hidden>
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand [animation-delay:-0.2s]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand [animation-delay:-0.1s]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand" />
              </span>
              <span>
                {lightPending
                  ? "답변 및 기록 초안 정리 중…"
                  : "시세 확인 후 답변 생성 중…"}
              </span>
            </div>
          </div>
        ) : null}

        {error ? (
          <p className="rounded-xl bg-up-soft px-3 py-2 text-sm font-semibold text-up">
            {error}
          </p>
        ) : null}
        <div ref={endRef} />
      </div>

      <div
        className="sticky z-30 border-t border-line bg-canvas/95 pt-3 backdrop-blur"
        style={{
          bottom: 0,
          paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))",
        }}
      >
        <div className="flex items-stretch gap-2">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            placeholder="질문하거나 기록을 지시해 보세요"
            disabled={pending}
            enterKeyHint="send"
            autoComplete="off"
            autoCorrect="off"
            aria-label="채팅 메시지"
            className="min-h-12 min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 text-base font-semibold text-ink placeholder:font-normal placeholder:text-muted outline-none focus:border-brand disabled:opacity-60"
          />
          <button
            type="button"
            onClick={send}
            disabled={pending || !input.trim()}
            className="shrink-0 rounded-xl bg-brand px-4 text-base font-extrabold text-white transition active:scale-95 disabled:opacity-50"
          >
            전송
          </button>
        </div>
      </div>
    </div>
  );
}
