"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { invokeEdgeStream } from "@/lib/edge";
import { executeAiRecord } from "@/lib/actions/ai-record";
import type { AiRecordDraft } from "@/lib/record";
import { ChatMarkdown } from "@/components/chat/ChatMarkdown";
import {
  RecordDraftCard,
  type DraftStatus,
} from "@/components/chat/RecordDraftCard";
import { IconCamera, IconClose, IconSparkles } from "@/components/ui/Icons";

export type Source = { title: string; uri: string };
export type DeepLink = { label: string; href: string };

export type ChatTurn = {
  role: "user" | "model";
  content: string;
  speakerName?: string;
  createdAt?: string;
  imagePreviewUrl?: string;
  sources?: Source[];
  followups?: string[];
  deepLinks?: DeepLink[];
  proposedRecords?: AiRecordDraft[];
  offTopic?: boolean;
};

function kstDateKey(iso?: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

function formatKstDateDivider(iso?: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "short",
  }).format(d);
}

function formatKstTime(iso?: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(d);
}

export type ChatPageContext = {
  path: string;
  label: string;
  ticker?: string;
};

export type SmartReminder = {
  id: string;
  tag: string;
  label: string;
  prompt: string;
};

const DEFAULT_STARTER_PROMPTS = [
  "지금 우리 순자산과 건강검진 요약해줘",
  "여윳돈 1천만원으로 주담대 중도상환 vs 투자 비교해줘",
  "환율이 1,500원 되면 우리 순자산 영향 알려줘",
  "오늘 코스피·나스닥 시세와 내 보유 종목 움직임 알려줘",
];

function contextualStarters(ctx: ChatPageContext | null): string[] {
  if (!ctx) return DEFAULT_STARTER_PROMPTS;
  if (ctx.ticker) {
    return [
      `${ctx.ticker} 현재 비중과 수익률 점검해줘`,
      `${ctx.ticker} 최근 시세 움직임과 뉴스 알려줘`,
      `${ctx.ticker} 배당이나 추가 매수 시 쏠림 영향은 어때?`,
      "지금 우리 순자산 요약해줘",
    ];
  }
  if (ctx.path.startsWith("/more/debts")) {
    return [
      "여윳돈 1천만원 중도상환하면 어느 대출이 제일 유리해?",
      "대출 금리가 0.5%p 오르면 월 이자가 얼마나 늘어?",
      "여윳돈 2천만원으로 대출 상환 vs 연 7% 투자 비교해줘",
      "이번 달 대출 원리금 납부 기록해줘",
    ];
  }
  if (ctx.path.startsWith("/calendar")) {
    return [
      "이번 달 다가오는 금융 일정과 납부액 정리해줘",
      "매년 7월 31일 재산세 50만원 일정 등록해줘",
      "곧 만기되는 예적금이나 대출 있어?",
      "지금 우리 순자산 요약해줘",
    ];
  }
  if (ctx.path.startsWith("/more/deposits")) {
    return [
      "예적금 전체 잔액과 만기 일정 정리해줘",
      "하나은행 정기예금 1천만원 연 3.5% 등록해줘",
      "즉시 쓸 수 있는 현금 비중이 적당한지 점검해줘",
      "지금 우리 순자산 요약해줘",
    ];
  }
  if (ctx.path.startsWith("/holdings")) {
    return [
      "보유 종목 수익률 상위·하위와 쏠림 점검해줘",
      "오늘 내 보유 종목 등락과 주요 뉴스 알려줘",
      "환율이 ±100원 움직이면 우리 포트폴리오 영향은?",
      "신한투자증권 매수 내역 기록해줘",
    ];
  }
  return DEFAULT_STARTER_PROMPTS;
}

type SpeechRecognitionEventLike = {
  results: ArrayLike<ArrayLike<{ transcript?: string }>>;
};
type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
};

type WindowWithSpeech = Window & {
  SpeechRecognition?: new () => SpeechRecognitionLike;
  webkitSpeechRecognition?: new () => SpeechRecognitionLike;
};

async function compressImageToBase64(
  file: File
): Promise<{ base64: string; mimeType: string; previewUrl: string }> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("이미지를 읽지 못했습니다."));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("이미지 디코딩에 실패했습니다."));
    el.src = dataUrl;
  });

  const maxDim = 1280;
  let { width, height } = img;
  if (width > maxDim || height > maxDim) {
    const ratio = Math.min(maxDim / width, maxDim / height);
    width = Math.max(1, Math.round(width * ratio));
    height = Math.max(1, Math.round(height * ratio));
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    const [, rawB64 = ""] = dataUrl.split(",");
    return { base64: rawB64, mimeType: file.type || "image/jpeg", previewUrl: dataUrl };
  }
  ctx.drawImage(img, 0, 0, width, height);
  const compressed = canvas.toDataURL("image/jpeg", 0.82);
  const [, base64 = ""] = compressed.split(",");
  return { base64, mimeType: "image/jpeg", previewUrl: compressed };
}

function newSessionId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `sess-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

type StreamFinalResponse = {
  reply: string;
  sources?: Source[];
  followups?: string[];
  deep_links?: DeepLink[];
  proposed_records?: AiRecordDraft[];
  off_topic?: boolean;
};

export function ChatClient({
  initialTurns = [],
  olderTurns = [],
  initialSessionId,
  speakerName = "회원",
  initialQuery = "",
  pageContext = null,
  reminders = [],
}: {
  initialTurns?: ChatTurn[];
  olderTurns?: ChatTurn[];
  initialSessionId?: string;
  speakerName?: string;
  initialQuery?: string;
  pageContext?: ChatPageContext | null;
  reminders?: SmartReminder[];
}) {
  const router = useRouter();
  const [sessionId, setSessionId] = useState<string>(
    () => initialSessionId || newSessionId()
  );
  const [turns, setTurns] = useState<ChatTurn[]>(initialTurns);
  const [showOlder, setShowOlder] = useState(false);
  const [savedPrevTurns, setSavedPrevTurns] = useState<ChatTurn[] | null>(null);
  const [input, setInput] = useState(initialQuery);
  const [pending, setPending] = useState(false);
  const [statusText, setStatusText] = useState<string>("답변 준비 중…");
  const [streamingText, setStreamingText] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [draftStatus, setDraftStatus] = useState<Record<string, DraftStatus>>({});
  const [attachedImage, setAttachedImage] = useState<{
    base64: string;
    mimeType: string;
    previewUrl: string;
    name: string;
  } | null>(null);
  const [listening, setListening] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(false);

  const endRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const autoSentRef = useRef(false);

  const starters = useMemo(() => contextualStarters(pageContext), [pageContext]);

  useEffect(() => {
    const w = window as WindowWithSpeech;
    setSpeechSupported(Boolean(w.SpeechRecognition || w.webkitSpeechRecognition));
  }, []);

  useEffect(() => {
    const q = initialQuery.trim();
    if (!q || autoSentRef.current) return;
    autoSentRef.current = true;
    sendMessage(q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuery]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns, pending, streamingText]);

  // Auto-grow textarea height smoothly up to ~5 lines
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }, [input]);

  function startNewChat() {
    if (pending) stopGenerating();
    if (turns.length) {
      setSavedPrevTurns(turns);
    }
    setTurns([]);
    setShowOlder(false);
    setSessionId(newSessionId());
    setError(null);
    setStreamingText("");
    setAttachedImage(null);
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  useEffect(() => {
    const onNewChat = () => startNewChat();
    window.addEventListener("bujattung:new-chat", onNewChat);
    return () => window.removeEventListener("bujattung:new-chat", onNewChat);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turns, pending]);

  function restorePrevChat() {
    if (!savedPrevTurns) return;
    setTurns(savedPrevTurns);
    setSavedPrevTurns(null);
  }

  function stopGenerating() {
    abortRef.current?.abort();
    abortRef.current = null;
  }

  async function handleImageFile(file: File | null) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("이미지 파일(PNG, JPG, WEBP)만 첨부할 수 있어요.");
      return;
    }
    try {
      setError(null);
      const compressed = await compressImageToBase64(file);
      setAttachedImage({ ...compressed, name: file.name || "스크린샷.jpg" });
    } catch (e) {
      setError(e instanceof Error ? e.message : "이미지 처리에 실패했습니다.");
    }
  }

  function toggleVoiceInput() {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const w = window as WindowWithSpeech;
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) return;
    try {
      const rec = new Ctor();
      rec.lang = "ko-KR";
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (e) => {
        const transcript = e.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
        }
      };
      rec.onerror = () => setListening(false);
      rec.onend = () => setListening(false);
      recognitionRef.current = rec;
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
    }
  }

  async function sendMessage(raw: string) {
    const message = raw.trim();
    const img = attachedImage;
    if ((!message && !img) || pending) return;

    const displayMessage =
      message || "첨부한 금융 이미지를 분석해서 요약하거나 기록 초안을 만들어줘";

    setInput("");
    setAttachedImage(null);
    setError(null);
    setPending(true);
    setStreamingText("");
    setStatusText(img ? "이미지 분석 및 자산 확인 중…" : "질문 확인 중…");

    const history = turns.slice(-8).map(({ role, content }) => ({ role, content }));
    const sentAt = new Date().toISOString();
    setTurns((t) => [
      ...t,
      {
        role: "user",
        content: displayMessage,
        speakerName,
        createdAt: sentAt,
        imagePreviewUrl: img?.previewUrl,
      },
    ]);

    const ctrl = new AbortController();
    abortRef.current = ctrl;

    try {
      const res = await invokeEdgeStream<StreamFinalResponse>(
        "wealth-chat",
        {
          message: displayMessage,
          history,
          session_id: sessionId,
          ...(pageContext ? { page_context: pageContext } : {}),
          ...(img
            ? { image_base64: img.base64, image_mime_type: img.mimeType }
            : {}),
        },
        {
          signal: ctrl.signal,
          onStatus: (st) => {
            if (st.message) setStatusText(st.message);
          },
          onDelta: (chunk) => {
            setStreamingText((prev) => prev + chunk);
          },
        }
      );

      setTurns((t) => [
        ...t,
        {
          role: "model",
          content: res.reply,
          createdAt: new Date().toISOString(),
          sources: res.sources || [],
          followups: res.followups || [],
          deepLinks: res.deep_links || [],
          proposedRecords: res.proposed_records || [],
          offTopic: res.off_topic === true,
        },
      ]);
      setStreamingText("");
    } catch (e) {
      const isAbort = e instanceof DOMException && e.name === "AbortError";
      if (isAbort) {
        if (streamingText.trim()) {
          setTurns((t) => [
            ...t,
            { role: "model", content: `${streamingText.trim()}\n\n(응답 생성이 중단되었습니다.)` },
          ]);
        } else {
          setTurns((t) => t.slice(0, -1));
          setInput(message);
        }
      } else {
        const msg = e instanceof Error ? e.message : "챗 실패";
        setError(
          /load failed/i.test(msg)
            ? "연결이 끊겼어요. 잠시 후 다시 보내거나 짧게 나눠서 물어보세요."
            : msg
        );
        setTurns((t) => t.slice(0, -1));
        setInput(message);
        if (img) setAttachedImage(img);
      }
      setStreamingText("");
    } finally {
      abortRef.current = null;
      setPending(false);
    }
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
  const visibleTurns = showOlder ? [...olderTurns, ...turns] : turns;
  const olderPairCount = Math.ceil(olderTurns.length / 2);

  return (
    <div className="flex min-h-[calc(100dvh-5.5rem)] flex-col">
      {/* Top toolbar */}
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <h1 className="text-lg font-extrabold tracking-tight text-ink">
              자산 챗
            </h1>
            <span className="inline-flex items-center gap-1 rounded-full bg-brand-soft px-2 py-0.5 text-[10px] font-extrabold text-brand-dark">
              <IconSparkles size={10} />
              <span>자산·투자·금융 전용</span>
            </span>
          </div>
          <p className="mt-0.5 truncate text-[11px] text-muted">
            {speakerName} 님
            {pageContext
              ? ` · ${pageContext.label}에서 이동`
              : " · 최근 10일 보관 · 10일 후 자동 삭제"}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {savedPrevTurns && !turns.length ? (
            <button
              type="button"
              onClick={restorePrevChat}
              className="rounded-xl border border-line bg-surface px-2.5 py-1.5 text-[11px] font-bold text-muted transition hover:text-ink"
            >
              이전 대화
            </button>
          ) : null}
          {turns.length > 0 ? (
            <button
              type="button"
              onClick={startNewChat}
              className="rounded-xl border border-line bg-surface px-2.5 py-1.5 text-[11px] font-extrabold text-ink transition active:scale-95 hover:border-brand/50"
            >
              + 새 대화
            </button>
          ) : null}
        </div>
      </div>

      {/* Messages area */}
      <div className="flex-1 space-y-3 overflow-y-auto pb-3">
        {olderTurns.length > 0 ? (
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => setShowOlder((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 py-1.5 text-[11px] font-bold text-muted shadow-sm transition hover:border-brand/50 hover:text-ink active:scale-95"
            >
              <span>
                {showOlder
                  ? "이전 대화 접기"
                  : `이전 대화 보기 (최근 10일 · ${olderPairCount}건)`}
              </span>
            </button>
          </div>
        ) : null}

        {!visibleTurns.length ? (
          <div className="space-y-3">
            {reminders.length > 0 ? (
              <div className="space-y-2 rounded-2xl border border-brand/25 bg-brand-soft/45 p-3.5">
                <p className="text-[11px] font-extrabold text-brand-dark">
                  놓치기 쉬운 자산 체크인
                </p>
                <div className="flex flex-col gap-1.5">
                  {reminders.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      disabled={pending}
                      onClick={() => sendMessage(r.prompt)}
                      className="flex items-center justify-between gap-2 rounded-xl bg-surface px-3 py-2.5 text-left text-xs font-bold text-ink shadow-sm transition active:scale-[0.98]"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="shrink-0 rounded-md bg-brand-soft px-1.5 py-0.5 text-[10px] font-extrabold text-brand-dark">
                          {r.tag}
                        </span>
                        <span className="truncate">{r.label}</span>
                      </span>
                      <span className="shrink-0 text-brand" aria-hidden>
                        →
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="space-y-3 rounded-2xl border border-line bg-surface p-4 shadow-soft">
              <div>
                <p className="text-base font-extrabold tracking-tight text-ink">
                  {pageContext
                    ? `${pageContext.label}에 대해 물어보세요`
                    : "무엇을 도와드릴까요?"}
                </p>
                <p className="mt-1 text-xs text-muted">
                  순자산·종목·환율·중도상환 시뮬레이션부터 말이나 캡처로
                  예적금·부채·매매·배당·일정까지 바로 기록할 수 있어요.
                </p>
              </div>
              <div className="flex flex-col gap-2">
                {starters.map((prompt) => (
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
          </div>
        ) : null}

        {visibleTurns.map((t, i) => {
          const drafts = t.proposedRecords || [];
          const pendingDrafts = drafts.filter((d) => {
            const st = draftStatus[d.draft_id]?.state;
            return st !== "saved" && st !== "cancelled";
          });
          const userLabel = t.speakerName || speakerName;
          const dateKey = kstDateKey(t.createdAt);
          const prevDateKey = i > 0 ? kstDateKey(visibleTurns[i - 1]?.createdAt) : null;
          const dateDivider =
            dateKey && dateKey !== prevDateKey
              ? formatKstDateDivider(t.createdAt)
              : null;
          const timeLabel = formatKstTime(t.createdAt);

          return (
            <div key={i} className="space-y-2">
              {dateDivider ? (
                <div className="flex items-center justify-center py-1">
                  <span className="rounded-full bg-surface-subtle px-3 py-1 text-[11px] font-bold text-muted ring-1 ring-line/80">
                    {dateDivider}
                  </span>
                </div>
              ) : null}
              <div
                className={`rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                  t.role === "user"
                    ? "ml-8 bg-brand text-white"
                    : t.offTopic
                      ? "mr-6 border border-warn-line bg-warn-soft/50 text-ink"
                      : "mr-6 border border-line bg-surface text-ink"
                }`}
              >
                <div className="mb-1 flex items-center justify-between gap-2 text-[11px] font-bold opacity-75">
                  <span>{t.role === "user" ? userLabel : "부자뚱"}</span>
                  <div className="flex items-center gap-1.5">
                    {t.offTopic ? (
                      <span className="rounded-full bg-surface/80 px-1.5 py-0.5 text-[10px] text-warn">
                        금융 전용 안내
                      </span>
                    ) : null}
                    {timeLabel ? (
                      <time className="text-[10px] font-medium tabular-nums">
                        {timeLabel}
                      </time>
                    ) : null}
                  </div>
                </div>

                {t.imagePreviewUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={t.imagePreviewUrl}
                    alt="첨부한 금융 스크린샷"
                    className="mb-2 max-h-44 rounded-xl border border-white/25 object-contain"
                  />
                ) : null}

                {t.role === "model" ? (
                  <ChatMarkdown content={t.content} />
                ) : (
                  <div className="whitespace-pre-wrap">{t.content}</div>
                )}

                {t.deepLinks?.length ? (
                  <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-line/70 pt-2">
                    {t.deepLinks.map((dl) => (
                      <Link
                        key={dl.href}
                        href={dl.href}
                        prefetch
                        className="inline-flex items-center gap-1 rounded-full bg-canvas px-2.5 py-1 text-[11px] font-extrabold text-brand-dark ring-1 ring-line transition hover:border-brand"
                      >
                        <span>{dl.label}</span>
                        <span aria-hidden>→</span>
                      </Link>
                    ))}
                  </div>
                ) : null}

                {t.sources?.length ? (
                  <ul className="mt-2.5 space-y-1 border-t border-line/70 pt-2 text-[11px] text-muted">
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

                  {drafts.map((d) => (
                    <RecordDraftCard
                      key={d.draft_id}
                      draft={d}
                      status={draftStatus[d.draft_id] || { state: "idle" }}
                      onSave={saveDraft}
                      onCancel={cancelDraft}
                    />
                  ))}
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
                  onClick={() => sendMessage(q)}
                  className="rounded-2xl border border-brand/30 bg-brand-soft px-4 py-2.5 text-left text-xs font-bold text-brand-dark transition-transform active:scale-[0.98] disabled:opacity-60"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {pending ? (
          <div className="mr-6 rounded-2xl border border-line bg-surface px-4 py-3 text-sm leading-relaxed text-ink">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-muted">부자뚱</span>
              <button
                type="button"
                onClick={stopGenerating}
                className="rounded-md bg-canvas px-2 py-0.5 text-[10px] font-extrabold text-muted hover:text-up"
              >
                중단
              </button>
            </div>
            {streamingText ? (
              <ChatMarkdown content={streamingText} />
            ) : null}
            <div
              className={`flex items-center gap-2 text-xs font-semibold text-brand ${
                streamingText ? "mt-2 border-t border-line/60 pt-2" : ""
              }`}
            >
              <span className="inline-flex gap-1" aria-hidden>
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand [animation-delay:-0.2s]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand [animation-delay:-0.1s]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand" />
              </span>
              <span>{statusText}</span>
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

      {/* Composer */}
      <div
        className="sticky z-30 border-t border-line bg-canvas/95 pt-2.5 backdrop-blur"
        style={{
          bottom: 0,
          paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))",
        }}
      >
        {attachedImage ? (
          <div className="mb-2 flex items-center gap-2.5 rounded-xl border border-brand/30 bg-surface p-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={attachedImage.previewUrl}
              alt="첨부 미리보기"
              className="h-11 w-11 rounded-lg border border-line object-cover"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-extrabold text-ink">
                {attachedImage.name}
              </p>
              <p className="text-[10px] text-muted">
                금융 스크린샷·영수증 자동 분석 준비됨
              </p>
            </div>
            <button
              type="button"
              onClick={() => setAttachedImage(null)}
              aria-label="이미지 제거"
              className="flex h-7 w-7 items-center justify-center rounded-full bg-canvas text-muted hover:text-ink"
            >
              <IconClose size={14} />
            </button>
          </div>
        ) : null}

        <div className="flex items-end gap-1.5">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="sr-only"
            onChange={(e) => {
              handleImageFile(e.target.files?.[0] || null);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            disabled={pending}
            onClick={() => fileInputRef.current?.click()}
            aria-label="금융 스크린샷 첨부"
            title="스크린샷·명세서 첨부"
            className="flex h-11 w-10 shrink-0 items-center justify-center rounded-xl border border-line bg-surface text-muted transition active:scale-95 hover:text-brand disabled:opacity-50"
          >
            <IconCamera size={18} />
          </button>

          {speechSupported ? (
            <button
              type="button"
              disabled={pending}
              onClick={toggleVoiceInput}
              aria-label={listening ? "음성 입력 중지" : "음성으로 입력"}
              title="음성 입력"
              className={`flex h-11 w-10 shrink-0 items-center justify-center rounded-xl border transition active:scale-95 disabled:opacity-50 ${
                listening
                  ? "border-up bg-up-soft text-up animate-pulse"
                  : "border-line bg-surface text-muted hover:text-brand"
              }`}
            >
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden>
                <rect x="9" y="3" width="6" height="11" rx="3" stroke="currentColor" strokeWidth="2" />
                <path
                  d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M9 21h6"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          ) : null}

          <textarea
            ref={textareaRef}
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onPaste={(e) => {
              const items = e.clipboardData?.items;
              if (!items) return;
              for (const item of Array.from(items)) {
                if (item.type.startsWith("image/")) {
                  const file = item.getAsFile();
                  if (file) {
                    e.preventDefault();
                    handleImageFile(file);
                    break;
                  }
                }
              }
            }}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing &&
                e.keyCode !== 229
              ) {
                e.preventDefault();
                send();
              }
            }}
            placeholder={
              listening
                ? "말씀해 주세요…"
                : "자산·투자 질문, 시뮬레이션, 말로 바로 기록…"
            }
            disabled={pending}
            enterKeyHint="send"
            aria-label="채팅 메시지"
            className="min-h-11 max-h-32 min-w-0 flex-1 resize-none rounded-xl border border-line bg-surface px-3 py-2.5 text-sm font-semibold text-ink placeholder:font-normal placeholder:text-muted outline-none focus:border-brand disabled:opacity-60"
          />

          <button
            type="button"
            onClick={send}
            disabled={pending || (!input.trim() && !attachedImage)}
            className="h-11 shrink-0 rounded-xl bg-brand px-4 text-sm font-extrabold text-white transition active:scale-95 disabled:opacity-50"
          >
            전송
          </button>
        </div>
      </div>
    </div>
  );
}
