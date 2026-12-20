"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  createDebt,
  updateDebt,
  deleteDebt,
  changeDebtRate,
  recordDebtPayment,
  recordBatchDebtPayments,
  adjustDebt,
} from "@/lib/actions/record";
import {
  DEBT_KIND_OPTIONS,
  OWNERSHIP_OPTIONS,
  RATE_TYPE_OPTIONS,
  REPAYMENT_METHOD_OPTIONS,
  estimateMonthlyDebtCashflow,
  splitMonthlyPayment,
} from "@/lib/record";
import { DEBT_KIND_KO, REPAYMENT_METHOD_KO } from "@/lib/insights";
import type { DebtRow } from "@/lib/portfolio";
import { todayKst } from "@/lib/dates";
import { ActionForm, Field, Panel, inputClass } from "@/components/record/FormUI";
import { StatusBanner, filterChipClass } from "@/components/ui";
import { fmtKrw } from "@/lib/money";

type DebtItem = DebtRow & { id: string };
type Account = { id: string; institution: string | null };
type ActionTab = "batch" | "pay" | "adjust" | "rate" | "edit";

function today() {
  return todayKst();
}

function defaultPaymentDate(paymentDay?: number | null): string {
  const t = today();
  if (!paymentDay || paymentDay < 1 || paymentDay > 31) return t;
  const [yStr, mStr] = t.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const maxDay = new Date(y, m, 0).getDate();
  const d = Math.min(paymentDay, maxDay);
  return `${yStr}-${mStr}-${String(d).padStart(2, "0")}`;
}

function parseNonNeg(raw: string): number | null {
  if (raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

type BatchRowState = {
  checked: boolean;
  tx_date: string;
  principal: string;
  interest: string;
  memo: string;
};

function buildInitialBatchState(debts: DebtItem[]): Record<string, BatchRowState> {
  const out: Record<string, BatchRowState> = {};
  for (const d of debts) {
    const cf = estimateMonthlyDebtCashflow(d);
    const hasRegular = Number(d.principal || 0) > 0 && Number(d.monthly_payment || 0) > 0;
    out[d.id] = {
      checked: d.debt_kind === "student" && hasRegular,
      tx_date: defaultPaymentDate(d.payment_day),
      principal: String(cf.monthlyPrincipal),
      interest: String(cf.monthlyInterest),
      memo: d.debt_kind === "student" ? "대출분할상환" : "정기 원리금 납부",
    };
  }
  return out;
}

function BatchPayPanel({ debts }: { debts: DebtItem[] }) {
  const router = useRouter();
  const activeDebts = useMemo(
    () => debts.filter((d) => Number(d.principal || 0) > 0),
    [debts]
  );
  const [rows, setRows] = useState<Record<string, BatchRowState>>(() =>
    buildInitialBatchState(activeDebts)
  );
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  function selectByKind(kind: string) {
    setRows((prev) => {
      const next = { ...prev };
      for (const d of activeDebts) {
        if (!next[d.id]) continue;
        next[d.id] = {
          ...next[d.id],
          checked: kind === "all" ? true : kind === "none" ? false : d.debt_kind === kind,
        };
      }
      return next;
    });
  }

  function updateRow(id: string, patch: Partial<BatchRowState>) {
    setRows((prev) => ({
      ...prev,
      [id]: { ...prev[id], ...patch },
    }));
  }

  const selectedItems = useMemo(() => {
    const list: Array<{
      debt: DebtItem;
      tx_date: string;
      principal: number;
      interest: number;
      amount: number;
      memo: string;
      invalid: boolean;
    }> = [];
    for (const d of activeDebts) {
      const r = rows[d.id];
      if (!r?.checked) continue;
      const p = parseNonNeg(r.principal) ?? -1;
      const i = parseNonNeg(r.interest) ?? -1;
      const bal = Number(d.principal || 0);
      const amt = Math.max(0, p) + Math.max(0, i);
      const invalid = p < 0 || i < 0 || amt <= 0 || p > bal;
      list.push({
        debt: d,
        tx_date: r.tx_date || today(),
        principal: p,
        interest: i,
        amount: amt,
        memo: r.memo,
        invalid,
      });
    }
    return list;
  }, [activeDebts, rows]);

  const totals = useMemo(() => {
    return selectedItems.reduce(
      (acc, x) => ({
        amount: acc.amount + x.amount,
        principal: acc.principal + Math.max(0, x.principal),
        interest: acc.interest + Math.max(0, x.interest),
        hasInvalid: acc.hasInvalid || x.invalid,
      }),
      { amount: 0, principal: 0, interest: 0, hasInvalid: false }
    );
  }, [selectedItems]);

  const kinds = useMemo(
    () => [...new Set(activeDebts.map((d) => d.debt_kind || "other"))],
    [activeDebts]
  );

  function handleSubmit() {
    if (!selectedItems.length || totals.hasInvalid) return;
    start(async () => {
      const payload = selectedItems.map((x) => ({
        debt_id: x.debt.id,
        tx_date: x.tx_date,
        amount: x.amount,
        principal_portion: x.principal,
        interest_portion: x.interest,
        memo: x.memo,
      }));
      const fd = new FormData();
      fd.set("items_json", JSON.stringify(payload));
      const res = await recordBatchDebtPayments(fd);
      setMsg({ ok: res.ok, text: res.message });
      if (res.ok) router.refresh();
    });
  }

  return (
    <div className="space-y-3">
      <p className="text-xs leading-relaxed text-muted">
        체크한 대출의 월 정기 납부를 한 번에 기록합니다. 예상 원금·이자가 자동 채워지며, 일할 계산 등으로 1원 단위 차이가 있으면 수정 후 저장하세요.
      </p>

      <div className="flex flex-wrap gap-1.5">
        {kinds.map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => selectByKind(k)}
            className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${filterChipClass(
              false
            )}`}
          >
            {DEBT_KIND_KO[k] || k}만 선택
          </button>
        ))}
        <button
          type="button"
          onClick={() => selectByKind("all")}
          className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${filterChipClass(
            false
          )}`}
        >
          전체 선택
        </button>
        <button
          type="button"
          onClick={() => selectByKind("none")}
          className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${filterChipClass(
            false
          )}`}
        >
          선택 해제
        </button>
      </div>

      <div className="space-y-2">
        {activeDebts.map((d) => {
          const r = rows[d.id];
          if (!r) return null;
          const p = parseNonNeg(r.principal) ?? 0;
          const i = parseNonNeg(r.interest) ?? 0;
          const sum = p + i;
          const bal = Number(d.principal || 0);
          const methodLabel =
            d.repayment_method && REPAYMENT_METHOD_KO[d.repayment_method]
              ? REPAYMENT_METHOD_KO[d.repayment_method]
              : "";

          return (
            <div
              key={d.id}
              className={`rounded-xl border p-3 transition ${
                r.checked
                  ? "border-brand/50 bg-surface"
                  : "border-line bg-surface-subtle/60"
              }`}
            >
              <label className="flex cursor-pointer items-start justify-between gap-2">
                <div className="flex items-start gap-2 min-w-0">
                  <input
                    type="checkbox"
                    checked={r.checked}
                    onChange={(e) => updateRow(d.id, { checked: e.target.checked })}
                    className="mt-0.5 h-4 w-4 accent-brand"
                  />
                  <div className="min-w-0">
                    <div className="truncate text-xs font-extrabold text-ink">
                      {d.lender}
                    </div>
                    <div className="text-[11px] tabular-nums text-muted">
                      잔금 {fmtKrw(bal)} · 연 {Number(d.interest_rate || 0)}%
                      {methodLabel ? ` · ${methodLabel}` : ""}
                      {d.payment_day ? ` · ${d.payment_day}일` : ""}
                    </div>
                  </div>
                </div>
                {r.checked ? (
                  <span className="shrink-0 text-xs font-extrabold tabular-nums text-brand">
                    {fmtKrw(sum)}
                  </span>
                ) : null}
              </label>

              {r.checked ? (
                <div className="mt-2.5 grid grid-cols-3 gap-2">
                  <label className="block space-y-1">
                    <span className="text-[10px] font-bold text-muted">납부일</span>
                    <input
                      type="date"
                      value={r.tx_date}
                      onChange={(e) => updateRow(d.id, { tx_date: e.target.value })}
                      className="w-full rounded-lg border border-line bg-surface-subtle px-2 py-1.5 text-xs font-semibold text-ink outline-none focus:border-brand"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[10px] font-bold text-muted">원금(원)</span>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      step={1}
                      value={r.principal}
                      onChange={(e) => updateRow(d.id, { principal: e.target.value })}
                      className="w-full rounded-lg border border-line bg-surface-subtle px-2 py-1.5 text-xs font-semibold tabular-nums text-ink outline-none focus:border-brand"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[10px] font-bold text-muted">이자(원)</span>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      step={1}
                      value={r.interest}
                      onChange={(e) => updateRow(d.id, { interest: e.target.value })}
                      className="w-full rounded-lg border border-line bg-surface-subtle px-2 py-1.5 text-xs font-semibold tabular-nums text-ink outline-none focus:border-brand"
                    />
                  </label>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      {selectedItems.length > 0 ? (
        <div className="rounded-xl border border-line bg-surface-subtle px-3 py-2.5 text-xs">
          <div className="flex items-center justify-between font-bold text-ink tabular-nums">
            <span>선택 {selectedItems.length}건 합계</span>
            <span>{fmtKrw(totals.amount)}</span>
          </div>
          <div className="mt-0.5 flex flex-wrap gap-x-3 text-[11px] tabular-nums text-muted">
            <span>원금 {fmtKrw(totals.principal)}</span>
            <span>이자 {fmtKrw(totals.interest)}</span>
          </div>
        </div>
      ) : null}

      <button
        type="button"
        disabled={pending || !selectedItems.length || totals.hasInvalid}
        onClick={handleSubmit}
        className="w-full rounded-xl bg-brand px-4 py-3 text-sm font-extrabold text-white transition hover:bg-brand-dark press-card disabled:opacity-50"
      >
        {pending
          ? "일괄 저장 중…"
          : `선택 ${selectedItems.length}건 납부 일괄 기록`}
      </button>

      {msg ? (
        <StatusBanner tone={msg.ok ? "success" : "error"}>{msg.text}</StatusBanner>
      ) : null}
    </div>
  );
}

function PayFields({ debt }: { debt: DebtItem }) {
  const balance = Number(debt.principal || 0);
  const rate = Number(debt.interest_rate || 0);
  const cf = estimateMonthlyDebtCashflow(debt);
  const hasPreset = Number(debt.monthly_payment || 0) > 0;

  const [amountRaw, setAmountRaw] = useState(
    hasPreset ? String(cf.monthlyTotal) : ""
  );
  const [afterBalRaw, setAfterBalRaw] = useState("");
  const [principalRaw, setPrincipalRaw] = useState(
    debt.repayment_method === "equal_principal" && hasPreset
      ? String(cf.monthlyPrincipal)
      : ""
  );
  const [interestRaw, setInterestRaw] = useState(
    debt.repayment_method === "equal_principal" && hasPreset
      ? String(cf.monthlyInterest)
      : ""
  );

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
      <input type="hidden" name="debt_id" value={debt.id} />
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
          defaultValue={defaultPaymentDate(debt.payment_day)}
          className={inputClass}
        />
      </Field>
      <Field label="메모">
        <input
          name="memo"
          className={inputClass}
          defaultValue={debt.debt_kind === "student" ? "대출분할상환" : "정기 원리금 납부"}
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

function DebtMetaFields({
  defaults,
  accounts,
  includeEffectiveDate = false,
}: {
  defaults?: Partial<DebtItem>;
  accounts: Account[];
  includeEffectiveDate?: boolean;
}) {
  const [method, setMethod] = useState(
    defaults?.repayment_method || "equal_payment"
  );

  return (
    <>
      <Field label="대출명/기관">
        <input
          name="lender"
          required
          defaultValue={defaults?.lender || ""}
          placeholder="예: 한국장학재단 학자금대출 (2023-1 등록금)"
          className={inputClass}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="종류">
          <select
            name="debt_kind"
            className={inputClass}
            defaultValue={defaults?.debt_kind || "mortgage"}
          >
            {DEBT_KIND_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="소유">
          <select
            name="ownership"
            className={inputClass}
            defaultValue={defaults?.ownership || "mine"}
          >
            {OWNERSHIP_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="현재 잔금(원)">
          <input
            name="principal"
            type="number"
            inputMode="numeric"
            min={0}
            step={1}
            required
            defaultValue={defaults?.principal ?? ""}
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
            defaultValue={defaults?.original_principal ?? 0}
            placeholder="예: 350000000"
            className={inputClass}
          />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="상환 방식">
          <select
            name="repayment_method"
            className={inputClass}
            value={method}
            onChange={(e) => setMethod(e.target.value)}
          >
            {REPAYMENT_METHOD_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="금리 유형">
          <select
            name="rate_type"
            className={inputClass}
            defaultValue={defaults?.rate_type || "variable"}
          >
            {RATE_TYPE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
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
            defaultValue={defaults?.interest_rate ?? 3.5}
            placeholder="예: 4.57"
            className={inputClass}
          />
        </Field>
        <Field
          label={
            method === "equal_principal"
              ? "월 고정 원금(원, 선택)"
              : "월 정기 납입액(원, 선택)"
          }
        >
          <input
            name="monthly_payment"
            type="number"
            inputMode="numeric"
            min={0}
            step={1}
            defaultValue={defaults?.monthly_payment ?? ""}
            placeholder={method === "equal_principal" ? "예: 57330" : "예: 63310"}
            className={inputClass}
          />
        </Field>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Field label="납입일(매월)">
          <input
            name="payment_day"
            type="number"
            inputMode="numeric"
            min={1}
            max={31}
            step={1}
            defaultValue={defaults?.payment_day ?? ""}
            placeholder="1~31"
            className={inputClass}
          />
        </Field>
        <Field label="실행일">
          <input
            name="start_date"
            type="date"
            defaultValue={
              defaults?.start_date ? String(defaults.start_date).slice(0, 10) : ""
            }
            className={inputClass}
          />
        </Field>
        <Field label="만기일">
          <input
            name="due_date"
            type="date"
            defaultValue={
              defaults?.due_date ? String(defaults.due_date).slice(0, 10) : ""
            }
            className={inputClass}
          />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="계좌번호 (선택)">
          <input
            name="account_number"
            defaultValue={defaults?.account_number || ""}
            placeholder="예: 2022-2-01-01-3167333"
            className={inputClass}
          />
        </Field>
        {includeEffectiveDate ? (
          <Field label="이자율 적용일 (선택)">
            <input
              name="effective_date"
              type="date"
              defaultValue={today()}
              className={inputClass}
            />
          </Field>
        ) : (
          <Field label="연결 계좌 (선택)">
            <select
              name="account_id"
              className={inputClass}
              defaultValue={defaults?.account_id || ""}
            >
              <option value="">없음</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.institution || "계좌"}
                </option>
              ))}
            </select>
          </Field>
        )}
      </div>
      {includeEffectiveDate ? (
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
      ) : null}
      <Field label="메모">
        <input
          name="memo"
          defaultValue={defaults?.memo || ""}
          className={inputClass}
        />
      </Field>
    </>
  );
}

function EditDebtSection({
  debt,
  accounts,
}: {
  debt: DebtItem;
  accounts: Account[];
}) {
  const router = useRouter();
  const [confirmDel, setConfirmDel] = useState(false);
  const [delMsg, setDelMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [deleting, startDel] = useTransition();

  function handleDelete() {
    startDel(async () => {
      const fd = new FormData();
      fd.set("debt_id", debt.id);
      const res = await deleteDebt(fd);
      setDelMsg({ ok: res.ok, text: res.message });
      setConfirmDel(false);
      if (res.ok) router.refresh();
    });
  }

  return (
    <div className="space-y-3">
      <ActionForm action={updateDebt} submitLabel="정보 저장">
        <input type="hidden" name="debt_id" value={debt.id} />
        <DebtMetaFields defaults={debt} accounts={accounts} />
      </ActionForm>

      <div className="border-t border-line pt-3">
        {confirmDel ? (
          <div className="flex items-center justify-between gap-2 rounded-xl bg-up-soft px-3 py-2.5 text-xs">
            <span className="font-bold text-up">
              상환 이력까지 모두 삭제됩니다.
            </span>
            <div className="flex shrink-0 gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={handleDelete}
                className="rounded-lg bg-up px-2.5 py-1 font-extrabold text-white disabled:opacity-50"
              >
                {deleting ? "삭제 중…" : "삭제 확인"}
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmDel(false)}
                className="rounded-lg bg-surface px-2.5 py-1 font-bold text-muted"
              >
                취소
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmDel(true)}
            className="w-full rounded-xl border border-line py-2 text-xs font-bold text-muted transition hover:border-up/40 hover:text-up"
          >
            이 부채 삭제
          </button>
        )}
        {delMsg ? (
          <StatusBanner tone={delMsg.ok ? "success" : "error"} className="mt-2">
            {delMsg.text}
          </StatusBanner>
        ) : null}
      </div>
    </div>
  );
}

export function DebtForms({
  debts,
  accounts,
}: {
  debts: DebtRow[];
  accounts: Account[];
}) {
  const withId = debts.filter((d): d is DebtItem => Boolean(d.id));
  const [debtId, setDebtId] = useState(withId[0]?.id ?? "");
  const [action, setAction] = useState<ActionTab>(
    withId.length > 1 ? "batch" : "pay"
  );

  const selected = useMemo(
    () => withId.find((d) => d.id === debtId) ?? withId[0] ?? null,
    [withId, debtId]
  );

  return (
    <div className="space-y-4">
      {selected ? (
        <Panel title="부채 관리">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ...(withId.length > 1 ? ([["batch", "일괄 납부"]] as const) : []),
                ["pay", "월 납부"],
                ["adjust", "중도상환·차입"],
                ["rate", "이자율 변경"],
                ["edit", "정보 수정"],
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

          {action !== "batch" ? (
            <div className="mt-3">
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
            </div>
          ) : null}

          <div className="mt-4">
            {action === "batch" ? <BatchPayPanel debts={withId} /> : null}

            {action === "pay" ? (
              <ActionForm
                key={`pay-${selected.id}`}
                action={recordDebtPayment}
                submitLabel="납부 기록"
              >
                <PayFields debt={selected} />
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

            {action === "edit" ? (
              <EditDebtSection
                key={`edit-${selected.id}`}
                debt={selected}
                accounts={accounts}
              />
            ) : null}
          </div>
        </Panel>
      ) : null}

      <Panel title="부채 등록">
        <ActionForm action={createDebt} submitLabel="등록">
          <DebtMetaFields accounts={accounts} includeEffectiveDate />
        </ActionForm>
      </Panel>
    </div>
  );
}
