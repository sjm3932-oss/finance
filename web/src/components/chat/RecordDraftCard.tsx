"use client";

import Link from "next/link";
import { useState } from "react";
import type { AiRecordActionType, AiRecordDraft } from "@/lib/record";

export type DraftStatus = {
  state: "idle" | "saving" | "saved" | "cancelled" | "error";
  message?: string;
};

type EditableFieldSpec = {
  key: string;
  label: string;
  type: "text" | "number" | "date" | "ownership";
  step?: string;
};

const EDITABLE_FIELDS_BY_ACTION: Partial<Record<AiRecordActionType, EditableFieldSpec[]>> = {
  create_deposit: [
    { key: "institution", label: "금융기관", type: "text" },
    { key: "name", label: "상품명", type: "text" },
    { key: "principal", label: "원금 (원)", type: "number" },
    { key: "current_value", label: "현재 잔액 (원)", type: "number" },
    { key: "monthly_amount", label: "월 납입액 (원)", type: "number" },
    { key: "interest_rate", label: "연 이자율 (%)", type: "number", step: "0.01" },
    { key: "start_date", label: "가입일", type: "date" },
    { key: "maturity_date", label: "만기일", type: "date" },
    { key: "ownership", label: "소유", type: "ownership" },
    { key: "memo", label: "메모", type: "text" },
  ],
  update_deposit: [
    { key: "institution", label: "금융기관", type: "text" },
    { key: "name", label: "상품명", type: "text" },
    { key: "principal", label: "원금 (원)", type: "number" },
    { key: "current_value", label: "현재 잔액 (원)", type: "number" },
    { key: "monthly_amount", label: "월 납입액 (원)", type: "number" },
    { key: "interest_rate", label: "연 이자율 (%)", type: "number", step: "0.01" },
    { key: "maturity_date", label: "만기일", type: "date" },
    { key: "ownership", label: "소유", type: "ownership" },
    { key: "memo", label: "메모", type: "text" },
  ],
  create_other_asset: [
    { key: "name", label: "자산명", type: "text" },
    { key: "value_krw", label: "현재 평가액 (원)", type: "number" },
    { key: "cost_krw", label: "매수가/원가 (원)", type: "number" },
    { key: "ownership", label: "소유", type: "ownership" },
    { key: "memo", label: "메모", type: "text" },
  ],
  update_other_asset: [
    { key: "name", label: "자산명", type: "text" },
    { key: "value_krw", label: "현재 평가액 (원)", type: "number" },
    { key: "cost_krw", label: "매수가/원가 (원)", type: "number" },
    { key: "ownership", label: "소유", type: "ownership" },
    { key: "memo", label: "메모", type: "text" },
  ],
  create_debt: [
    { key: "lender", label: "대출명/기관", type: "text" },
    { key: "principal", label: "잔금 (원)", type: "number" },
    { key: "interest_rate", label: "연 이자율 (%)", type: "number", step: "0.01" },
    { key: "monthly_payment", label: "월 납입액 (원)", type: "number" },
    { key: "payment_day", label: "납입일 (1~31)", type: "number" },
    { key: "due_date", label: "만기일", type: "date" },
    { key: "ownership", label: "소유", type: "ownership" },
    { key: "memo", label: "메모", type: "text" },
  ],
  update_debt: [
    { key: "lender", label: "대출명/기관", type: "text" },
    { key: "principal", label: "잔금 (원)", type: "number" },
    { key: "interest_rate", label: "연 이자율 (%)", type: "number", step: "0.01" },
    { key: "monthly_payment", label: "월 납입액 (원)", type: "number" },
    { key: "payment_day", label: "납입일 (1~31)", type: "number" },
    { key: "due_date", label: "만기일", type: "date" },
    { key: "ownership", label: "소유", type: "ownership" },
    { key: "memo", label: "메모", type: "text" },
  ],
  change_debt_rate: [
    { key: "interest_rate", label: "변경 연 이자율 (%)", type: "number", step: "0.01" },
    { key: "effective_date", label: "적용일", type: "date" },
    { key: "memo", label: "메모", type: "text" },
  ],
  record_debt_payment: [
    { key: "amount", label: "납부 금액 (원)", type: "number" },
    { key: "tx_date", label: "납부일", type: "date" },
    { key: "memo", label: "메모", type: "text" },
  ],
  adjust_debt: [
    { key: "amount", label: "금액 (원)", type: "number" },
    { key: "tx_date", label: "일자", type: "date" },
    { key: "memo", label: "메모", type: "text" },
  ],
  create_trade: [
    { key: "ticker", label: "티커", type: "text" },
    { key: "name", label: "종목명", type: "text" },
    { key: "trade_date", label: "매매일", type: "date" },
    { key: "quantity", label: "수량", type: "number", step: "0.0001" },
    { key: "price", label: "단가", type: "number", step: "0.01" },
    { key: "fee", label: "수수료", type: "number", step: "0.01" },
    { key: "reason", label: "메모", type: "text" },
  ],
  create_dividend: [
    { key: "ticker", label: "티커", type: "text" },
    { key: "amount", label: "배당금", type: "number", step: "0.01" },
    { key: "pay_date", label: "지급일", type: "date" },
    { key: "memo", label: "메모", type: "text" },
  ],
  create_account: [
    { key: "institution", label: "금융기관", type: "text" },
    { key: "currency", label: "통화 (KRW/USD)", type: "text" },
    { key: "ownership", label: "소유", type: "ownership" },
    { key: "memo", label: "메모", type: "text" },
  ],
  update_account: [
    { key: "institution", label: "금융기관", type: "text" },
    { key: "currency", label: "통화 (KRW/USD)", type: "text" },
    { key: "ownership", label: "소유", type: "ownership" },
    { key: "memo", label: "메모", type: "text" },
  ],
  create_cash_flow: [
    { key: "category", label: "항목", type: "text" },
    { key: "amount", label: "금액 (원)", type: "number" },
    { key: "flow_date", label: "일자", type: "date" },
    { key: "memo", label: "메모", type: "text" },
  ],
  create_calendar_schedule: [
    { key: "title", label: "일정 이름", type: "text" },
    { key: "event_date", label: "날짜", type: "date" },
    { key: "amount_krw", label: "예상 금액 (원)", type: "number" },
    { key: "ownership", label: "소유", type: "ownership" },
    { key: "memo", label: "메모", type: "text" },
  ],
};

function destinationLinkForAction(action: AiRecordActionType): { label: string; href: string } | null {
  switch (action) {
    case "create_deposit":
    case "update_deposit":
    case "delete_deposit":
      return { label: "예적금 화면 보기", href: "/more/deposits" };
    case "create_other_asset":
    case "update_other_asset":
    case "delete_other_asset":
      return { label: "기타자산 보기", href: "/more/other-assets" };
    case "create_debt":
    case "update_debt":
    case "delete_debt":
    case "change_debt_rate":
    case "record_debt_payment":
    case "adjust_debt":
      return { label: "부채 화면 보기", href: "/more/debts" };
    case "create_trade":
    case "create_dividend":
      return { label: "보유 종목 보기", href: "/holdings" };
    case "create_cash_flow":
      return { label: "현금흐름 보기", href: "/flows" };
    case "create_calendar_schedule":
    case "delete_calendar_schedule":
      return { label: "자산 캘린더 보기", href: "/calendar" };
    default:
      return null;
  }
}

export function RecordDraftCard({
  draft,
  status,
  onSave,
  onCancel,
}: {
  draft: AiRecordDraft;
  status: DraftStatus;
  onSave: (draft: AiRecordDraft) => void;
  onCancel: (draftId: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [editedPayload, setEditedPayload] = useState<Record<string, string>>(
    () => ({ ...(draft.payload || {}) })
  );

  const isSaving = status.state === "saving";
  const isSaved = status.state === "saved";
  const isCancelled = status.state === "cancelled";
  const editableFields = !draft.destructive
    ? (EDITABLE_FIELDS_BY_ACTION[draft.action] || []).filter(
        (f) =>
          f.key in editedPayload ||
          ["memo", "reason", "ownership", "amount_krw", "monthly_payment"].includes(f.key)
      )
    : [];
  const destLink = destinationLinkForAction(draft.action);

  function handleSave() {
    onSave({ ...draft, payload: editedPayload });
  }

  return (
    <div
      className={`rounded-2xl border bg-surface p-4 shadow-soft ${
        draft.destructive
          ? "border-up/40"
          : isSaved
            ? "border-brand/40"
            : "border-line"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className={`rounded-md px-2 py-0.5 text-[11px] font-extrabold ${
            draft.destructive
              ? "bg-up-soft text-up"
              : "bg-brand-soft text-brand-dark"
          }`}
        >
          {draft.badge}
        </span>

        <div className="flex items-center gap-2">
          {!isSaved && !isCancelled && editableFields.length > 0 ? (
            <button
              type="button"
              disabled={isSaving}
              onClick={() => setEditing((v) => !v)}
              className="text-[11px] font-bold text-muted hover:text-ink disabled:opacity-50"
            >
              {editing ? "수정 닫기" : "값 수정"}
            </button>
          ) : null}
          {isSaved ? (
            <span className="text-xs font-extrabold text-brand">저장 완료</span>
          ) : isCancelled ? (
            <span className="text-xs font-bold text-muted">취소됨</span>
          ) : null}
        </div>
      </div>

      <div className="mt-2 text-sm font-extrabold tracking-tight text-ink">
        {draft.title}
      </div>

      {!editing && draft.details.length ? (
        <dl className="mt-2.5 space-y-1 border-t border-line/80 pt-2.5 text-xs">
          {draft.details.map((row, idx) => (
            <div
              key={`${row.label}-${idx}`}
              className="flex items-start justify-between gap-3"
            >
              <dt className="shrink-0 font-semibold text-muted">{row.label}</dt>
              <dd className="text-right font-bold text-ink tabular-nums">
                {row.value}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}

      {editing && !isSaved && !isCancelled ? (
        <div className="mt-2.5 space-y-2 border-t border-line/80 pt-2.5">
          {editableFields.map((f) => {
            const val = editedPayload[f.key] ?? "";
            return (
              <label key={f.key} className="block space-y-1">
                <span className="block text-[11px] font-bold text-muted">
                  {f.label}
                </span>
                {f.type === "ownership" ? (
                  <select
                    value={val || "joint"}
                    onChange={(e) =>
                      setEditedPayload((prev) => ({
                        ...prev,
                        [f.key]: e.target.value,
                      }))
                    }
                    className="w-full rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-xs font-bold text-ink"
                  >
                    <option value="joint">공동</option>
                    <option value="mine">정명</option>
                    <option value="spouse">지수</option>
                  </select>
                ) : (
                  <input
                    type={f.type}
                    step={f.step}
                    value={val}
                    onChange={(e) =>
                      setEditedPayload((prev) => ({
                        ...prev,
                        [f.key]: e.target.value,
                      }))
                    }
                    className="w-full rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-xs font-bold text-ink tabular-nums"
                  />
                )}
              </label>
            );
          })}
        </div>
      ) : null}

      {status.state === "saved" && status.message ? (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-xl bg-brand-soft px-3 py-2 text-xs font-bold text-brand-dark">
          <span>{status.message}</span>
          {destLink ? (
            <Link
              href={destLink.href}
              className="shrink-0 underline underline-offset-2"
            >
              {destLink.label} →
            </Link>
          ) : null}
        </div>
      ) : null}

      {status.state === "error" && status.message ? (
        <p className="mt-3 rounded-xl bg-up-soft px-3 py-2 text-xs font-bold text-up">
          {status.message}
        </p>
      ) : null}

      {!isSaved && !isCancelled ? (
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            disabled={isSaving}
            onClick={handleSave}
            className={`flex-1 rounded-xl px-3 py-2.5 text-xs font-extrabold text-white transition active:scale-[0.98] disabled:opacity-60 ${
              draft.destructive ? "bg-up" : "bg-brand"
            }`}
          >
            {isSaving
              ? "반영 중…"
              : draft.destructive
                ? "삭제 확인"
                : editing
                  ? "수정 내용으로 저장"
                  : "저장하기"}
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={() => onCancel(draft.draft_id)}
            className="rounded-xl border border-line bg-canvas px-3.5 py-2.5 text-xs font-bold text-muted transition active:scale-[0.98] disabled:opacity-60"
          >
            취소
          </button>
        </div>
      ) : null}
    </div>
  );
}
