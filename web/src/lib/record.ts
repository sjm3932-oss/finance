export const ASSET_KIND_OPTIONS = [
  { value: "real_estate", label: "부동산" },
  { value: "pension", label: "연금" },
  { value: "insurance", label: "보험" },
  { value: "crypto", label: "암호화폐" },
  { value: "other", label: "기타" },
] as const;

export const DEPOSIT_KIND_OPTIONS = [
  { value: "demand", label: "입출금" },
  { value: "time", label: "정기예금" },
  { value: "installment", label: "적금" },
  { value: "subscription", label: "청약" },
  { value: "cma", label: "CMA" },
  { value: "other", label: "기타" },
] as const;

export const OWNERSHIP_OPTIONS = [
  { value: "mine", label: "정명" },
  { value: "spouse", label: "지수" },
] as const;

export const DEBT_KIND_OPTIONS = [
  { value: "mortgage", label: "주택담보" },
  { value: "jeonse", label: "전세자금" },
  { value: "credit", label: "신용" },
  { value: "card", label: "카드" },
  { value: "student", label: "학자금" },
  { value: "other", label: "기타" },
] as const;

export const REPAYMENT_METHOD_OPTIONS = [
  { value: "equal_payment", label: "원리금균등" },
  { value: "equal_principal", label: "원금균등" },
  { value: "bullet", label: "만기일시" },
  { value: "other", label: "기타" },
] as const;

export const RATE_TYPE_OPTIONS = [
  { value: "variable", label: "변동금리" },
  { value: "fixed", label: "고정금리" },
] as const;

export const ACCOUNT_TYPE_OPTIONS = [
  { value: "brokerage", label: "증권" },
  { value: "bank", label: "은행" },
  { value: "loan", label: "대출" },
] as const;

export const INCOME_CATEGORIES = [
  "월급",
  "사업소득",
  "이자",
  "증권입금",
  "예수금이자",
  "기타수입",
] as const;

export const EXPENSE_CATEGORIES = [
  "생활비",
  "주거",
  "식비",
  "교통",
  "보험",
  "세금납부",
  "이체/저축",
  "증권출금",
  "기타지출",
] as const;

export function splitMonthlyPayment(
  balance: number,
  annualRatePct: number,
  payment: number
): { interest: number; principal: number } {
  const bal = Math.max(0, Number(balance) || 0);
  const pay = Math.max(0, Number(payment) || 0);
  const interest = Math.round((bal * (Number(annualRatePct) || 0)) / 100 / 12);
  if (pay <= interest) {
    return { interest: pay, principal: 0 };
  }
  const principal = Math.min(bal, pay - interest);
  return { interest, principal };
}

export function estimateMonthlyDebtCashflow(debt: {
  principal?: number | null;
  interest_rate?: number | null;
  repayment_method?: string | null;
  monthly_payment?: number | null;
}): {
  monthlyInterest: number;
  monthlyPrincipal: number;
  monthlyTotal: number;
} {
  const bal = Math.max(0, Number(debt.principal) || 0);
  if (bal <= 0) {
    return { monthlyInterest: 0, monthlyPrincipal: 0, monthlyTotal: 0 };
  }
  const rate = Math.max(0, Number(debt.interest_rate) || 0);
  const monthlyInterest = Math.round((bal * rate) / 100 / 12);
  const configured = Math.max(0, Number(debt.monthly_payment) || 0);
  const method = debt.repayment_method || "equal_payment";

  if (method === "equal_principal") {
    const monthlyPrincipal = configured > 0 ? Math.min(bal, Math.round(configured)) : 0;
    return {
      monthlyInterest,
      monthlyPrincipal,
      monthlyTotal: monthlyPrincipal + monthlyInterest,
    };
  }
  if (method === "bullet") {
    return {
      monthlyInterest,
      monthlyPrincipal: 0,
      monthlyTotal: monthlyInterest,
    };
  }
  if (configured > 0) {
    const total = Math.min(bal + monthlyInterest, Math.round(configured));
    const principal = Math.max(0, Math.min(bal, total - monthlyInterest));
    return {
      monthlyInterest: Math.min(monthlyInterest, total),
      monthlyPrincipal: principal,
      monthlyTotal: total,
    };
  }
  return {
    monthlyInterest,
    monthlyPrincipal: 0,
    monthlyTotal: monthlyInterest,
  };
}

export type ActionResult = { ok: true; message: string } | { ok: false; message: string };

export type AiRecordActionType =
  | "create_deposit"
  | "update_deposit"
  | "delete_deposit"
  | "create_other_asset"
  | "update_other_asset"
  | "delete_other_asset"
  | "create_debt"
  | "update_debt"
  | "delete_debt"
  | "change_debt_rate"
  | "record_debt_payment"
  | "adjust_debt"
  | "create_trade"
  | "create_dividend"
  | "create_account"
  | "update_account"
  | "create_cash_flow"
  | "create_calendar_schedule"
  | "delete_calendar_schedule";

export type AiRecordDraft = {
  draft_id: string;
  action: AiRecordActionType;
  badge: string;
  destructive?: boolean;
  title: string;
  details: Array<{ label: string; value: string }>;
  payload: Record<string, string>;
};
