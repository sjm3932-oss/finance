"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { invokeEdge } from "@/lib/edge";
import { Field, inputClass, Panel } from "@/components/record/FormUI";

type Account = { id: string; institution: string | null };

const DOC_TYPES = [
  { id: "auto", label: "자동 판별" },
  { id: "holdings", label: "보유" },
  { id: "trades", label: "매매" },
  { id: "dividends", label: "배당" },
  { id: "debt", label: "부채" },
] as const;

export function OcrUploadForm({ accounts }: { accounts: Account[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [docType, setDocType] = useState<string>("auto");
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!file) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const chosen = file || (fd.get("file") instanceof File ? (fd.get("file") as File) : null);
    if (!chosen || !chosen.size) {
      setErr("스크린샷 이미지를 선택해 주세요.");
      return;
    }
    const accountId = String(fd.get("account_id") || "");

    start(async () => {
      setErr(null);
      setMsg("이미지 업로드 및 AI 분석 중… (수 초 걸릴 수 있어요)");
      try {
        const supabase = createClient();
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) throw new Error("로그인이 필요합니다.");

        const stamp = new Date()
          .toISOString()
          .replace(/[-:]/g, "")
          .replace(/\.\d+Z$/, "Z");
        const safe = chosen.name.replace(/\//g, "_");
        const path = `${user.id}/${stamp}_${crypto.randomUUID().replace(/-/g, "")}_${safe}`;
        const mime = chosen.type || "image/png";

        const { error: upErr } = await supabase.storage
          .from("ocr-screenshots")
          .upload(path, chosen, { contentType: mime, upsert: false });
        if (upErr) throw new Error(upErr.message);

        const result = await invokeEdge<{
          staging_id: string;
          status: string;
          error_msg?: string | null;
        }>("ocr-parse", {
          image_path: path,
          account_id: accountId || null,
          doc_type: docType,
          mime_type: mime,
        });

        if (result.status === "failed") {
          setMsg(
            `인식 실패로 임시 저장되었습니다. ${result.error_msg || ""} 검토 화면에서 확인하세요.`
          );
        } else {
          setMsg("인식 완료! 검토 화면으로 이동합니다…");
        }
        router.push(`/ocr/review?id=${result.staging_id}`);
        router.refresh();
      } catch (e) {
        setErr(e instanceof Error ? e.message : "업로드에 실패했습니다.");
        setMsg(null);
      }
    });
  }

  return (
    <Panel title="스크린샷 자동 인식">
      <p className="mb-3 text-xs text-muted">
        증권·은행·대출 앱 화면을 캡처해 올리면 AI가 종목·매매·부채 내역을 추출해
        검토 화면으로 넘겨드려요.
      </p>
      <form className="space-y-4" onSubmit={onSubmit}>
        <label
          className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-4 py-6 text-center transition ${
            previewUrl
              ? "border-brand/50 bg-brand-soft/30"
              : "border-line bg-canvas/70 hover:border-brand/50"
          } ${pending ? "pointer-events-none opacity-60" : ""}`}
        >
          <input
            name="file"
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="sr-only"
            disabled={pending}
            onChange={(e) => {
              const f = e.target.files?.[0] || null;
              setFile(f);
              setErr(null);
            }}
          />
          {previewUrl ? (
            <div className="w-full space-y-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={previewUrl}
                alt="선택한 스크린샷 미리보기"
                className="mx-auto max-h-48 rounded-xl border border-line object-contain"
              />
              <p className="truncate text-xs font-bold text-brand-dark">
                {file?.name} · 탭하여 변경
              </p>
            </div>
          ) : (
            <>
              <div className="flex h-11 w-11 items-center justify-center rounded-full bg-brand-soft text-brand-dark">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden>
                  <path
                    d="M4 16.5V18a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-1.5M12 4v11m0-11-4 4m4-4 4 4"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
              <p className="mt-2.5 text-sm font-extrabold text-ink">
                스크린샷 선택하기
              </p>
              <p className="mt-0.5 text-xs text-muted">
                PNG · JPG · WEBP 이미지 지원
              </p>
            </>
          )}
        </label>

        <div>
          <span className="mb-1.5 block text-xs font-bold text-muted">
            문서 유형
          </span>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="문서 유형">
            {DOC_TYPES.map((dt) => {
              const active = docType === dt.id;
              return (
                <button
                  key={dt.id}
                  type="button"
                  disabled={pending}
                  aria-pressed={active}
                  onClick={() => setDocType(dt.id)}
                  className={`rounded-xl px-3 py-2 text-xs font-bold transition ${
                    active
                      ? "bg-brand text-white"
                      : "bg-canvas text-muted ring-1 ring-line hover:text-ink"
                  }`}
                >
                  {dt.label}
                </button>
              );
            })}
          </div>
        </div>

        <Field label="연결 계좌 (권장)">
          <select
            name="account_id"
            className={inputClass}
            defaultValue=""
            disabled={pending}
          >
            <option value="">선택 안 함</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.institution || a.id}
              </option>
            ))}
          </select>
        </Field>

        <button
          type="submit"
          disabled={pending || !file}
          className="w-full rounded-xl bg-brand px-4 py-3 text-sm font-extrabold text-white transition active:scale-[0.98] disabled:opacity-50"
        >
          {pending ? "AI 분석 중…" : "업로드 · 인식 시작"}
        </button>
      </form>
      {msg ? (
        <p className="mt-3 rounded-xl bg-brand-soft px-3 py-2 text-sm font-semibold text-brand-dark">
          {msg}
        </p>
      ) : null}
      {err ? (
        <p className="mt-3 rounded-xl bg-rose-500/10 px-3 py-2 text-sm font-semibold text-up">
          {err}
        </p>
      ) : null}
    </Panel>
  );
}
