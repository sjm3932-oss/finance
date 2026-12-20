"use client";

import { useMemo, useState } from "react";
import {
  createDebt,
  changeDebtRate,
  recordDebtPayment,
  adjustDebt,
} from "@/lib/actions/record";
import {
  DEBT_KIND_OPTIONS,
  OWNERSHIP_OPTIONS,
  splitMonthlyPayment,
} from "@/lib/record";
import { todayKst } from "@/lib/dates";
import { ActionForm, Field, Panel, inputClass } from "@/components/record/FormUI";
import { fmtKrw } from "@/lib/money";

type Debt = {
  id?: string;
  lender: string | null;
  principal: number | null;
  interest_rate?: number | null;
};

type Account = { id: string; institution: string | null };

type ActionTab = "pay" | "rate" | "adjust";

function today() {
  return todayKst();
}

function parseNonNeg(raw: string): number | null {
  if (raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function PayFields({
  debtId,
  balance,
  rate,
}: {
  debtId: string;
  balance: number;
  rate: number;
}) {
  const [amountRaw, setAmountRaw] = useState("");
  const [afterBalRaw, setAfterBalRaw] = useState("");
  const [principalRaw, setPrincipalRaw] = useState("");
  const [interestRaw, setInterestRaw] = useState("");

  const amount = parseNonNeg(amountRaw);
  const principalIn = parseNonNeg(principalRaw);
  const interestIn = parseNonNeg(interestRaw);

  const preview = useMemo(() => {
    if (amount === null || amount <= 0) return null;
    if (principalIn !== null || interestIn !== null) {
      let principal: number;
      let interest: number;
      if (principalIn !== null && interestIn !== null) {
        principal = principalIn;
        interest = interestIn;
      } else if (principalIn !== null) {
        principal = principalIn;
        interest = amount - principalIn;
      } else {
        interest = interestIn!;
        principal = amount - interestIn!;
      }
      const mismatch = Math.abs(principal + interest - amount) > 1;
      const invalid =
        principal < 0 || interest < 0 || principal > balance || mismatch;
      return {
        mode: "manual" as const,
        principal,
        interest,
        balanceAfter: Math.max(balance - principal, 0),
        invalid,
        mismatch,
        exceeds: principal > balance,
      };
    }
    const split = splitMonthlyPayment(balance, rate, amount);
    return {
      mode: "auto" as const,
      principal: split.principal,
      interest: split.interest,
      balanceAfter: Math.max(balance - split.principal, 0),
      invalid: false,
      mismatch: false,
      exceeds: false,
    };
  }, [amount, principalIn, interestIn, balance, rate]);

  function handleAfterBalanceChange(v: string) {
    setAfterBalRaw(v);
    const nextBal = parseNonNeg(v);
    if (nextBal === null) return;
    const p = Math.max(0, Math.round(balance - nextBal));
    setPrincipalRaw(String(p));
    if (amount !== null && amount >= p) {
      setInterestRaw(String(Math.round(amount - p)));
    } else {
      setInterestRaw("");
    }
  }

  function handleAmountChange(v: string) {
    setAmountRaw(v);
    const nextAmt = parseNonNeg(v);
    const nextBal = parseNonNeg(afterBalRaw);
    if (nextAmt !== null && nextBal !== null) {
      const p = Math.max(0, Math.round(balance - nextBal));
      if (nextAmt >= p) {
        setPrincipalRaw(String(p));
        setInterestRaw(String(Math.round(nextAmt - p)));
      }
    }
  }

  return (
    <>
      <input type="hidden" name="debt_id" value={debtId} />
      <Field label="납부 금액(총액, 원)">
        <input
          name="amount"
          type="number"
          inputMode="numeric"
          min={1}
          step={1}
          required
          value={amountRaw}
          onChange={(e) => handleAmountChange(e.target.value)}
          placeholder="예: 1367363"
          className={inputClass}
        />
      </Field>

      <Field label="상환 후 남은 대출금 (선택 · 입력 시 원금/이자 자동 계산)">
        <input
          type="number"
          inputMode="numeric"
          min={0}
          step={1}
          value={afterBalRaw}
          onChange={(e) => handleAfterBalanceChange(e.target.value)}
          placeholder={`현재 잔금 ${balance.toLocaleString("ko-KR")}원`}
          className={inputClass}
        />
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="원금 상환액 (선택, 원)">
          <input
            name="principal_portion"
            type="number"
            inputMode="numeric"
            min={0}
            step={1}
            value={principalRaw}
            onChange={(e) => {
              setAfterBalRaw("");
              setPrincipalRaw(e.target.value);
            }}
            placeholder="자동 계산"
            className={inputClass}
          />
        </Field>
        <Field label="이자 납부액 (선택, 원)">
          <input
            name="interest_portion"
            type="number"
            inputMode="numeric"
            min={0}
            step={1}
            value={interestRaw}
            onChange={(e) => {
              setAfterBalRaw("");
              setInterestRaw(e.target.value);
            }}
            placeholder="자동 계산"
            className={inputClass}
          />
        </Field>
      </div>

      {preview ? (
        <div
          className={`rounded-xl border px-3 py-2.5 text-xs ${
            preview.invalid
              ? "border-up/40 bg-up-soft text-up"
              : "border-line bg-surface-subtle text-muted"
          }`}
        >
          <div className="flex items-center justify-between font-bold">
            <span>
              {preview.mode === "manual"
                ? "직접 입력 기준"
                : `연 ${rate}% 자동 추정 (비워둘 시)`}
            </span>
            <span>잔금 {fmtKrw(preview.balanceAfter)}</span>
          </div>
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 font-semibold text-ink">
            <span>원금 {fmtKrw(preview.principal)}</span>
            <span>이자 {fmtKrw(preview.interest)}</span>
          </div>
          {preview.mismatch ? (
            <p className="mt-1 font-semibold text-up">
              원금 + 이자 합계가 납부 금액과 다릅니다.
            </p>
          ) : null}
          {preview.exceeds ? (
            <p className="mt-1 font-semibold text-up">
              원금 상환액이 현재 잔금을 초과합니다.
            </p>
          ) : null}
        </div>
      ) : (
        <p className="text-[11px] text-muted">
          원금·이자를 비워두면 현재 금리로 자동 분리됩니다. 은행 앱의 남은 대출금을 입력하면 원금·이자가 1원 단위로 자동 채워집니다.
        </p>
      )}

      <Field label="납부일">
        <input
          name="tx_date"
          type="date"
          defaultValue={today()}
          className={inputClass}
        />
      </Field>
      <Field label="메모">
        <input
          name="memo"
          className={inputClass}
          defaultValue="월 원리금 납부"
        />
      </Field>
    </>
  );
}

function AdjustFields({
  debtId,
  balance,
}: {
  debtId: string;
  balance: number;
}) {
  const [txType, setTxType] = useState<"repayment" | "increase">("repayment");
  const [amountRaw, setAmountRaw] = useState("");
  const [interestRaw, setInterestRaw] = useState("");

  const amount = parseNonNeg(amountRaw);
  const interest = parseNonNeg(interestRaw) ?? 0;

  return (
    <>
      <input type="hidden" name="debt_id" value={debtId} />
      <Field label="유형">
        <select
          name="tx_type"
          className={inputClass}
          value={txType}
          onChange={(e) =>
            setTxType(e.target.value === "increase" ? "increase" : "repayment")
          }
        >
          <option value="repayment">원금 상환 (중도상환)</option>
          <option value="increase">추가 차입</option>
        </select>
      </Field>
      <Field label={txType === "repayment" ? "상환 원금(원)" : "차입 금액(원)"}>
        <input
          name="amount"
          type="number"
          inputMode="numeric"
          min={1}
          step={1}
          required
          value={amountRaw}
          onChange={(e) => setAmountRaw(e.target.value)}
          placeholder="예: 5000000"
          className={inputClass}
        />
      </Field>
      {txType === "repayment" ? (
        <Field label="경과이자 (선택, 원)">
          <input
            name="interest_portion"
            type="number"
            inputMode="numeric"
            min={0}
            step={1}
            value={interestRaw}
            onChange={(e) => setInterestRaw(e.target.value)}
            placeholder="0 (중도상환 시 함께 낸 이자)"
            className={inputClass}
          />
        </Field>
      ) : null}
      {amount !== null && amount > 0 ? (
        <div className="rounded-xl border border-line bg-canvas px-3 py-2 text-xs text-muted">
          {txType === "repayment" ? (
            <div className="flex flex-wrap justify-between gap-2 font-semibold text-ink">
              <span>총 출금 {fmtKrw(amount + interest)}</span>
              <span>잔금 {fmtKrw(Math.max(balance - amount, 0))}</span>
            </div>
          ) : (
            <div className="flex justify-between font-semibold text-ink">
              <span>추가 차입 {fmtKrw(amount)}</span>
              <span>잔금 {fmtKrw(balance + amount)}</span>
            </div>
          )}
        </div>
      ) : null}
      <Field label="일자">
        <input
          name="tx_date"
          type="date"
          defaultValue={today()}
          className={inputClass}
        />
      </Field>
      <Field label="메모">
        <input
          name="memo"
          className={inputClass}
          placeholder={txType === "repayment" ? "예: 중도상환" : "예: 추가 차입"}
        />
      </Field>
    </>
  );
}

export function DebtForms({
  debts,
  accounts,
}: {
  debts: Debt[];
  accounts: Account[];
}) {
  const withId = debts.filter((d) => d.id) as (Debt & { id: string })[];
  const [debtId, setDebtId] = useState(withId[0]?.id ?? "");
  const [action, setAction] = useState<ActionTab>("pay");

  const selected = useMemo(
    () => withId.find((d) => d.id === debtId) ?? withId[0] ?? null,
    [withId, debtId]
  );

  return (
    <div className="space-y-4">
      {selected ? (
        <Panel title="부채 관리">
          <Field label="부채">
            <select
              className={inputClass}
              value={selected.id}
              onChange={(e) => setDebtId(e.target.value)}
            >
              {withId.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.lender} · {fmtKrw(d.principal)}
                  {d.interest_rate != null ? ` · ${d.interest_rate}%` : ""}
                </option>
              ))}
            </select>
          </Field>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {(
              [
                ["pay", "월 납부"],
                ["adjust", "중도상환·차입"],
                ["rate", "이자율 변경"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setAction(id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  action === id
                    ? "bg-brand text-white"
                    : "bg-canvas text-muted ring-1 ring-line"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="mt-4">
            {action === "pay" ? (
              <ActionForm
                key={`pay-${selected.id}`}
                action={recordDebtPayment}
                submitLabel="납부 기록"
              >
                <PayFields
                  debtId={selected.id}
                  balance={Number(selected.principal || 0)}
                  rate={Number(selected.interest_rate || 0)}
                />
              </ActionForm>
            ) : null}

            {action === "rate" ? (
              <ActionForm
                key={`rate-${selected.id}`}
                action={changeDebtRate}
                submitLabel="이자율 저장"
              >
                <input type="hidden" name="debt_id" value={selected.id} />
                <Field label="새 연 이자율(%)">
                  <input
                    name="interest_rate"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="any"
                    required
                    defaultValue={Number(selected.interest_rate || 0)}
                    placeholder="예: 4.57"
                    className={inputClass}
                  />
                </Field>
                <Field label="적용일">
                  <input
                    name="effective_date"
                    type="date"
                    defaultValue={today()}
                    className={inputClass}
                  />
                </Field>
                <Field label="사유">
                  <input
                    name="memo"
                    placeholder="예: 금융채 1년 기준금리 갱신"
                    className={inputClass}
                  />
                </Field>
              </ActionForm>
            ) : null}

            {action === "adjust" ? (
              <ActionForm
                key={`adj-${selected.id}`}
                action={adjustDebt}
                submitLabel="기록"
              >
                <AdjustFields
                  debtId={selected.id}
                  balance={Number(selected.principal || 0)}
                />
              </ActionForm>
            ) : null}
          </div>
        </Panel>
      ) : null}

      <Panel title="부채 등록">
        <ActionForm action={createDebt} submitLabel="등록">
          <Field label="대출명/기관">
            <input
              name="lender"
              required
              placeholder="예: SC제일은행 FHL 주택자금대출"
              className={inputClass}
            />
          </Field>
          <Field label="종류">
            <select name="debt_kind" className={inputClass} defaultValue="mortgage">
              {DEBT_KIND_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="현재 잔금(원)">
              <input
                name="principal"
                type="number"
                inputMode="numeric"
                min={0}
                step={1}
                required
                placeholder="예: 314596035"
                className={inputClass}
              />
            </Field>
            <Field label="최초 원금(원)">
              <input
                name="original_principal"
                type="number"
                inputMode="numeric"
                min={0}
                step={1}
                defaultValue={0}
                placeholder="예: 350000000"
                className={inputClass}
              />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="연 이자율(%)">
              <input
                name="interest_rate"
                type="number"
                inputMode="decimal"
                min={0}
                step="any"
                defaultValue={3.5}
                placeholder="예: 4.57"
                className={inputClass}
              />
            </Field>
            <Field label="만기일">
              <input name="due_date" type="date" className={inputClass} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="소유">
              <select name="ownership" className={inputClass} defaultValue="mine">
                {OWNERSHIP_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="이자율 적용일 (선택)">
              <input
                name="effective_date"
                type="date"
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
            <input name="memo" className={inputClass} />
          </Field>
        </ActionForm>
      </Panel>
    </div>
  );
}
