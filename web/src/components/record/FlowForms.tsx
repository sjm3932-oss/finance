"use client";

import { useState } from "react";
import { createTrade, createDividend, createCashFlow } from "@/lib/actions/record";
import { INTEREST_INCOME_CATEGORIES } from "@/lib/record";
import { todayKst } from "@/lib/dates";
import { ActionForm, Field, Panel, inputClass } from "@/components/record/FormUI";

type Account = { id: string; institution: string | null; currency?: string | null };
type FlowTab = "trade" | "dividend" | "interest";

function today() {
  return todayKst();
}

const TABS: { id: FlowTab; label: string }[] = [
  { id: "trade", label: "매매" },
  { id: "dividend", label: "배당" },
  { id: "interest", label: "이자수입" },
];

export function FlowForms({ accounts }: { accounts: Account[] }) {
  const [tab, setTab] = useState<FlowTab>("trade");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1.5">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              tab === t.id
                ? "bg-brand text-white"
                : "bg-surface text-muted ring-1 ring-line"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "trade" ? (
        <Panel title="매매">
          {!accounts.length ? (
            <p className="text-sm text-muted">먼저 계좌를 만드세요.</p>
          ) : (
            <ActionForm action={createTrade} submitLabel="매매 기록">
              <Field label="계좌">
                <select name="account_id" required className={inputClass}>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.institution || "계좌"}
                      {a.currency ? ` · ${a.currency}` : ""}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="구분">
                <select name="trade_type" className={inputClass} defaultValue="buy">
                  <option value="buy">매수</option>
                  <option value="sell">매도</option>
                </select>
              </Field>
              <Field label="티커">
                <input
                  name="ticker"
                  required
                  className={inputClass}
                  placeholder="AAPL / 005930"
                />
              </Field>
              <Field label="일자">
                <input
                  name="trade_date"
                  type="date"
                  required
                  defaultValue={today()}
                  className={inputClass}
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="수량">
                  <input
                    name="quantity"
                    type="number"
                    min={0}
                    step="any"
                    required
                    className={inputClass}
                  />
                </Field>
                <Field label="단가">
                  <input
                    name="price"
                    type="number"
                    min={0}
                    step="any"
                    required
                    className={inputClass}
                  />
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="수수료">
                  <input
                    name="fee"
                    type="number"
                    min={0}
                    step="any"
                    defaultValue={0}
                    className={inputClass}
                  />
                </Field>
                <Field label="통화">
                  <select name="currency" className={inputClass} defaultValue="KRW">
                    <option value="KRW">KRW</option>
                    <option value="USD">USD</option>
                  </select>
                </Field>
              </div>
              <Field label="메모">
                <input name="reason" className={inputClass} />
              </Field>
            </ActionForm>
          )}
        </Panel>
      ) : null}

      {tab === "dividend" ? (
        <Panel title="배당">
          <ActionForm action={createDividend} submitLabel="배당 기록">
            <Field label="계좌 (선택)">
              <select name="account_id" className={inputClass} defaultValue="">
                <option value="">없음</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.institution || "계좌"}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="티커">
              <input name="ticker" required className={inputClass} />
            </Field>
            <Field label="종목명">
              <input name="name" className={inputClass} placeholder="선택" />
            </Field>
            <Field label="지급일">
              <input
                name="pay_date"
                type="date"
                required
                defaultValue={today()}
                className={inputClass}
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="금액">
                <input
                  name="amount"
                  type="number"
                  min={0}
                  step="any"
                  required
                  className={inputClass}
                />
              </Field>
              <Field label="통화">
                <select name="currency" className={inputClass} defaultValue="KRW">
                  <option value="KRW">KRW</option>
                  <option value="USD">USD</option>
                </select>
              </Field>
            </div>
            <Field label="메모">
              <input name="memo" className={inputClass} />
            </Field>
          </ActionForm>
        </Panel>
      ) : null}

      {tab === "interest" ? (
        <Panel title="이자수입">
          <p className="mb-3 text-xs text-muted">
            예적금·예수금·CMA 등 이자수입을 기록하면 손익 분석에 반영됩니다.
          </p>
          <ActionForm action={createCashFlow} submitLabel="이자수입 기록">
            <input type="hidden" name="flow_type" value="income" />
            <Field label="이자 종류">
              <select
                name="category"
                required
                defaultValue={INTEREST_INCOME_CATEGORIES[0]}
                className={inputClass}
              >
                {INTEREST_INCOME_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="금액">
              <input
                name="amount"
                type="number"
                min={0}
                step="any"
                required
                className={inputClass}
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="통화">
                <select name="currency" className={inputClass} defaultValue="KRW">
                  <option value="KRW">KRW</option>
                  <option value="USD">USD</option>
                </select>
              </Field>
              <Field label="입금일">
                <input
                  name="flow_date"
                  type="date"
                  required
                  defaultValue={today()}
                  className={inputClass}
                />
              </Field>
            </div>
            <Field label="연결 계좌 (선택)">
              <select name="account_id" className={inputClass} defaultValue="">
                <option value="">없음</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.institution || "계좌"}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="메모">
              <input name="memo" className={inputClass} placeholder="예: 하나은행 정기예금 만기이자" />
            </Field>
          </ActionForm>
        </Panel>
      ) : null}
    </div>
  );
}
