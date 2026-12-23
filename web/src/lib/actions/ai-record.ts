"use server";

import type { ActionResult, AiRecordDraft } from "@/lib/record";
import {
  adjustDebt,
  changeDebtRate,
  createAccount,
  createCalendarSchedule,
  createCashFlow,
  createDebt,
  createDeposit,
  createDividend,
  createOtherAsset,
  createTrade,
  deleteCalendarSchedule,
  deleteDebt,
  deleteDeposit,
  deleteOtherAsset,
  recordDebtPayment,
  updateAccount,
  updateDebt,
  updateDeposit,
  updateOtherAsset,
} from "@/lib/actions/record";

function toFormData(payload: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [key, value] of Object.entries(payload || {})) {
    if (value !== undefined && value !== null) {
      fd.set(key, String(value));
    }
  }
  return fd;
}

export async function executeAiRecord(
  draft: AiRecordDraft
): Promise<ActionResult> {
  const fd = toFormData(draft.payload || {});
  switch (draft.action) {
    case "create_deposit":
      return createDeposit(fd);
    case "update_deposit":
      return updateDeposit(fd);
    case "delete_deposit":
      return deleteDeposit(fd);
    case "create_other_asset":
      return createOtherAsset(fd);
    case "update_other_asset":
      return updateOtherAsset(fd);
    case "delete_other_asset":
      return deleteOtherAsset(fd);
    case "create_debt":
      return createDebt(fd);
    case "update_debt":
      return updateDebt(fd);
    case "delete_debt":
      return deleteDebt(fd);
    case "change_debt_rate":
      return changeDebtRate(fd);
    case "record_debt_payment":
      return recordDebtPayment(fd);
    case "adjust_debt":
      return adjustDebt(fd);
    case "create_trade":
      return createTrade(fd);
    case "create_dividend":
      return createDividend(fd);
    case "create_account":
      return createAccount(fd);
    case "update_account":
      return updateAccount(fd);
    case "create_cash_flow":
      return createCashFlow(fd);
    case "create_calendar_schedule":
      return createCalendarSchedule(fd);
    case "delete_calendar_schedule":
      return deleteCalendarSchedule(fd);
    default:
      return { ok: false, message: "지원하지 않는 기록 작업입니다." };
  }
}
