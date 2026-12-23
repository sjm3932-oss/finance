// Record proposal staging & tool declarations for wealth-chat.
import { naverSearchTicker } from "../_shared/krTicker.ts";

export type RecordContext = {
  todayKst: string;
  speakerOwnership: string;
  accounts: Array<Record<string, unknown>>;
  holdings: Array<Record<string, unknown>>;
  deposits: Array<Record<string, unknown>>;
  otherAssets: Array<Record<string, unknown>>;
  debts: Array<Record<string, unknown>>;
  calendarSchedules: Array<Record<string, unknown>>;
};

export type RecordActionType =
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

export type RecordDraft = {
  draft_id: string;
  action: RecordActionType;
  badge: string;
  destructive?: boolean;
  title: string;
  details: Array<{ label: string; value: string }>;
  payload: Record<string, string>;
};

const OWNERSHIP_LABELS: Record<string, string> = {
  joint: "공동",
  mine: "정명",
  spouse: "지수",
};

const DEPOSIT_KIND_LABELS: Record<string, string> = {
  demand: "입출금",
  time: "정기예금",
  installment: "적금",
  subscription: "청약",
  cma: "CMA",
  other: "기타",
};

const ASSET_KIND_LABELS: Record<string, string> = {
  real_estate: "부동산",
  pension: "연금",
  insurance: "보험",
  crypto: "암호화폐",
  other: "기타",
};

const DEBT_KIND_LABELS: Record<string, string> = {
  mortgage: "주택담보",
  credit: "신용대출",
  card: "카드론",
  student: "학자금",
  jeonse: "전세자금",
  other: "기타",
};

const REPAYMENT_METHOD_LABELS: Record<string, string> = {
  equal_payment: "원리금균등",
  equal_principal: "원금균등",
  bullet: "만기일시",
  other: "기타",
};

const RATE_TYPE_LABELS: Record<string, string> = {
  variable: "변동금리",
  fixed: "고정금리",
};

const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  brokerage: "증권",
  bank: "은행",
  loan: "대출",
};

const SCHEDULE_KIND_LABELS: Record<string, string> = {
  tax: "세금",
  insurance: "보험",
  real_estate: "부동산",
  income: "수입",
  other: "기타",
};

const SCHEDULE_DIRECTION_LABELS: Record<string, string> = {
  inflow: "입금",
  outflow: "지출",
  info: "메모",
};

const SCHEDULE_RECURRENCE_LABELS: Record<string, string> = {
  once: "1회",
  monthly: "매월",
  yearly: "매년",
};

function fmtKrwLabel(n: number): string {
  return `₩${Math.round(n).toLocaleString("ko-KR")}`;
}

function fmtMoneyLabel(n: number, ccy: string): string {
  const code = (ccy || "KRW").toUpperCase();
  if (code === "USD") {
    return `$${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  }
  return fmtKrwLabel(n);
}

function cleanStr(v: unknown): string {
  return String(v ?? "").trim();
}

function cleanNum(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function normalizeOwnership(v: unknown, fallback: string): string {
  const s = cleanStr(v).toLowerCase();
  if (s === "mine" || s === "정명") return "mine";
  if (s === "spouse" || s === "지수") return "spouse";
  if (s === "joint" || s === "공동") return "joint";
  return fallback;
}

function normalizeDateStr(v: unknown): string {
  const s = cleanStr(v).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : "";
}

function looksLikeTicker(t: string): boolean {
  return /^\d[0-9A-Z]{5}$/.test(t) || /^[A-Z][A-Z0-9.-]{0,9}$/.test(t);
}

export async function stageProposedRecords(
  args: Record<string, unknown>,
  rc: RecordContext,
  sink: RecordDraft[]
): Promise<Record<string, unknown>> {
  const rawList = Array.isArray(args.records) ? args.records : [];
  if (!rawList.length) {
    return { ok: false, error: "records 배열에 최소 1건 이상의 항목이 필요합니다." };
  }

  const errors: string[] = [];
  const stagedSummaries: string[] = [];

  for (const rawItem of rawList.slice(0, 8)) {
    if (!rawItem || typeof rawItem !== "object") continue;
    const item = rawItem as Record<string, unknown>;
    const action = cleanStr(item.action) as RecordActionType;
    const draftId = crypto.randomUUID();

    if (action === "create_deposit" || action === "update_deposit") {
      const existing =
        action === "update_deposit"
          ? rc.deposits.find((d) => String(d.id) === cleanStr(item.id))
          : null;
      if (action === "update_deposit" && !existing) {
        errors.push(`수정할 예적금 id(${cleanStr(item.id) || "없음"})를 찾지 못했습니다.`);
        continue;
      }

      const institution = cleanStr(item.institution) || cleanStr(existing?.institution);
      const name = cleanStr(item.name) || cleanStr(existing?.name);
      const deposit_kind =
        cleanStr(item.deposit_kind) || cleanStr(existing?.deposit_kind) || "time";
      const monthlyKind =
        deposit_kind === "installment" || deposit_kind === "subscription";
      const ownership = normalizeOwnership(
        item.ownership,
        cleanStr(existing?.ownership) || "joint"
      );
      const principal =
        cleanNum(item.principal) ?? cleanNum(existing?.principal) ?? 0;
      const monthly_amount =
        cleanNum(item.monthly_amount) ?? cleanNum(existing?.monthly_amount) ?? 0;
      const current_value =
        cleanNum(item.current_value) ??
        cleanNum(existing?.current_value) ??
        (monthlyKind ? 0 : principal);
      const interest_rate =
        cleanNum(item.interest_rate) ?? cleanNum(existing?.interest_rate) ?? 0;
      const start_date =
        normalizeDateStr(item.start_date) || normalizeDateStr(existing?.start_date);
      const maturity_date =
        normalizeDateStr(item.maturity_date) || normalizeDateStr(existing?.maturity_date);
      const balance_as_of =
        normalizeDateStr(item.balance_as_of) ||
        normalizeDateStr(existing?.balance_as_of) ||
        (monthlyKind && current_value > 0 ? rc.todayKst : "");
      const payment_day = monthlyKind
        ? (cleanNum(item.payment_day) ?? cleanNum(existing?.payment_day))
        : null;
      const memo =
        item.memo !== undefined ? cleanStr(item.memo) : cleanStr(existing?.memo);

      if (!institution || !name) {
        errors.push("예적금 금융기관과 상품 이름이 모두 필요합니다.");
        continue;
      }
      if (!DEPOSIT_KIND_LABELS[deposit_kind]) {
        errors.push(`알 수 없는 예적금 종류: ${deposit_kind}`);
        continue;
      }
      if (monthlyKind) {
        if (monthly_amount === 0 && !(current_value > 0)) {
          errors.push(`${name}: 적금/청약의 월 납입액 또는 현재 잔액이 필요합니다.`);
          continue;
        }
        if (monthly_amount > 0 && (!start_date || !maturity_date)) {
          errors.push(`${name}: 월 납입 적금/청약은 가입일과 만기일이 필요합니다.`);
          continue;
        }
      }

      const payload: Record<string, string> = {
        institution,
        name,
        deposit_kind,
        principal: String(monthlyKind ? 0 : principal),
        current_value: String(current_value),
        monthly_amount: String(monthlyKind ? monthly_amount : 0),
        interest_rate: String(interest_rate),
        start_date,
        maturity_date,
        balance_as_of,
        ...(payment_day !== null && payment_day >= 1 && payment_day <= 31
          ? { payment_day: String(Math.trunc(payment_day)) }
          : {}),
        ownership,
        memo,
      };
      if (existing) payload.id = String(existing.id);

      const details: Array<{ label: string; value: string }> = [
        { label: "종류 · 소유", value: `${DEPOSIT_KIND_LABELS[deposit_kind]} · ${OWNERSHIP_LABELS[ownership]}` },
      ];
      if (monthlyKind) {
        details.push({ label: "월 납입액", value: fmtKrwLabel(monthly_amount) });
        if (current_value > 0) {
          details.push({
            label: "현재 잔액",
            value: `${fmtKrwLabel(current_value)}${balance_as_of ? ` (${balance_as_of} 기준)` : ""}`,
          });
        }
      } else {
        details.push({ label: "원금", value: fmtKrwLabel(principal) });
        if (current_value !== principal) {
          details.push({ label: "현재 잔액", value: fmtKrwLabel(current_value) });
        }
      }
      if (interest_rate > 0) details.push({ label: "연 이자율", value: `${interest_rate}%` });
      if (start_date || maturity_date) {
        details.push({ label: "기간", value: `${start_date || "미정"} ~ ${maturity_date || "미정"}` });
      }
      if (payment_day !== null && payment_day >= 1 && payment_day <= 31) {
        details.push({ label: "매월 납입일", value: `${Math.trunc(payment_day)}일` });
      }
      if (memo) details.push({ label: "메모", value: memo });

      sink.push({
        draft_id: draftId,
        action,
        badge: action === "create_deposit" ? "예적금 추가" : "예적금 수정",
        title: `${institution} · ${name}`,
        details,
        payload,
      });
      stagedSummaries.push(`${action}: ${institution} ${name}`);
      continue;
    }

    if (action === "delete_deposit") {
      const existing = rc.deposits.find((d) => String(d.id) === cleanStr(item.id));
      if (!existing) {
        errors.push(`삭제할 예적금 id(${cleanStr(item.id) || "없음"})를 찾지 못했습니다.`);
        continue;
      }
      sink.push({
        draft_id: draftId,
        action,
        badge: "예적금 삭제",
        destructive: true,
        title: `${cleanStr(existing.institution)} · ${cleanStr(existing.name)}`,
        details: [
          {
            label: "대상",
            value: `${DEPOSIT_KIND_LABELS[cleanStr(existing.deposit_kind)] || "예적금"} · ${OWNERSHIP_LABELS[cleanStr(existing.ownership)] || "공동"}`,
          },
        ],
        payload: { id: String(existing.id) },
      });
      stagedSummaries.push(`delete_deposit: ${cleanStr(existing.name)}`);
      continue;
    }

    if (action === "create_other_asset" || action === "update_other_asset") {
      const existing =
        action === "update_other_asset"
          ? rc.otherAssets.find((o) => String(o.id) === cleanStr(item.id))
          : null;
      if (action === "update_other_asset" && !existing) {
        errors.push(`수정할 기타자산 id(${cleanStr(item.id) || "없음"})를 찾지 못했습니다.`);
        continue;
      }
      const name = cleanStr(item.name) || cleanStr(existing?.name);
      const asset_kind =
        cleanStr(item.asset_kind) || cleanStr(existing?.asset_kind) || "other";
      const value_krw = cleanNum(item.value_krw) ?? cleanNum(existing?.value_krw);
      const cost_krw =
        item.cost_krw !== undefined
          ? cleanNum(item.cost_krw)
          : cleanNum(existing?.cost_krw);
      const ownership = normalizeOwnership(
        item.ownership,
        cleanStr(existing?.ownership) || "joint"
      );
      const memo =
        item.memo !== undefined ? cleanStr(item.memo) : cleanStr(existing?.memo);

      if (!name || value_krw === null || value_krw < 0) {
        errors.push("기타자산 이름과 현재 평가액(원)이 필요합니다.");
        continue;
      }
      if (!ASSET_KIND_LABELS[asset_kind]) {
        errors.push(`알 수 없는 기타자산 종류: ${asset_kind}`);
        continue;
      }

      const payload: Record<string, string> = {
        name,
        asset_kind,
        value_krw: String(value_krw),
        cost_krw: cost_krw !== null ? String(cost_krw) : "",
        ownership,
        memo,
      };
      if (existing) payload.id = String(existing.id);

      const prevVal = cleanNum(existing?.value_krw);
      const details: Array<{ label: string; value: string }> = [
        { label: "종류 · 소유", value: `${ASSET_KIND_LABELS[asset_kind]} · ${OWNERSHIP_LABELS[ownership]}` },
        {
          label: "현재 평가액",
          value:
            existing && prevVal !== null && prevVal !== value_krw
              ? `${fmtKrwLabel(prevVal)} → ${fmtKrwLabel(value_krw)}`
              : fmtKrwLabel(value_krw),
        },
      ];
      if (cost_krw !== null) details.push({ label: "매수가/원가", value: fmtKrwLabel(cost_krw) });
      if (memo) details.push({ label: "메모", value: memo });

      sink.push({
        draft_id: draftId,
        action,
        badge: action === "create_other_asset" ? "기타자산 추가" : "기타자산 수정",
        title: name,
        details,
        payload,
      });
      stagedSummaries.push(`${action}: ${name}`);
      continue;
    }

    if (action === "delete_other_asset") {
      const existing = rc.otherAssets.find((o) => String(o.id) === cleanStr(item.id));
      if (!existing) {
        errors.push(`삭제할 기타자산 id(${cleanStr(item.id) || "없음"})를 찾지 못했습니다.`);
        continue;
      }
      sink.push({
        draft_id: draftId,
        action,
        badge: "기타자산 삭제",
        destructive: true,
        title: cleanStr(existing.name),
        details: [
          { label: "현재 평가액", value: fmtKrwLabel(cleanNum(existing.value_krw) ?? 0) },
        ],
        payload: { id: String(existing.id) },
      });
      stagedSummaries.push(`delete_other_asset: ${cleanStr(existing.name)}`);
      continue;
    }

    if (action === "create_debt" || action === "update_debt") {
      const debtId = cleanStr(item.id) || cleanStr(item.debt_id);
      const existing =
        action === "update_debt"
          ? rc.debts.find((d) => String(d.id) === debtId)
          : null;
      if (action === "update_debt" && !existing) {
        errors.push(`수정할 부채 id(${debtId || "없음"})를 찾지 못했습니다.`);
        continue;
      }

      const lender = cleanStr(item.lender) || cleanStr(item.name) || cleanStr(existing?.lender);
      const rawKind = cleanStr(item.debt_kind) || cleanStr(existing?.debt_kind) || "other";
      const debt_kind = DEBT_KIND_LABELS[rawKind] ? rawKind : "other";
      const principal = cleanNum(item.principal) ?? cleanNum(existing?.principal);
      const original_principal =
        cleanNum(item.original_principal) ?? cleanNum(existing?.original_principal) ?? principal;
      const interest_rate =
        cleanNum(item.interest_rate) ?? cleanNum(existing?.interest_rate) ?? 0;
      const due_date = normalizeDateStr(item.due_date) || normalizeDateStr(existing?.due_date);
      const start_date =
        normalizeDateStr(item.start_date) || normalizeDateStr(existing?.start_date);
      const ownership = normalizeOwnership(
        item.ownership,
        cleanStr(existing?.ownership) || "joint"
      );
      const memo = item.memo !== undefined ? cleanStr(item.memo) : cleanStr(existing?.memo);
      const account_id = cleanStr(item.account_id) || cleanStr(existing?.account_id);
      const rawMethod =
        cleanStr(item.repayment_method) || cleanStr(existing?.repayment_method) || "equal_payment";
      const repayment_method = REPAYMENT_METHOD_LABELS[rawMethod] ? rawMethod : "equal_payment";
      const rawRateType =
        cleanStr(item.rate_type) || cleanStr(existing?.rate_type) || "variable";
      const rate_type = RATE_TYPE_LABELS[rawRateType] ? rawRateType : "variable";
      const payment_day =
        cleanNum(item.payment_day) ?? cleanNum(existing?.payment_day);
      const monthly_payment =
        cleanNum(item.monthly_payment) ?? cleanNum(existing?.monthly_payment);

      if (!lender || principal === null || principal < 0) {
        errors.push("부채 이름(기관)과 잔금(원)이 필요합니다.");
        continue;
      }

      const payload: Record<string, string> = {
        ...(existing ? { debt_id: String(existing.id) } : {}),
        lender,
        debt_kind,
        principal: String(principal),
        original_principal: String(original_principal ?? principal),
        interest_rate: String(interest_rate),
        due_date,
        start_date,
        account_id,
        ownership,
        memo,
        repayment_method,
        rate_type,
        ...(payment_day !== null && payment_day >= 1 && payment_day <= 31
          ? { payment_day: String(Math.trunc(payment_day)) }
          : {}),
        ...(monthly_payment !== null && monthly_payment >= 0
          ? { monthly_payment: String(Math.round(monthly_payment)) }
          : {}),
      };

      const details: Array<{ label: string; value: string }> = [
        { label: "종류 · 소유", value: `${DEBT_KIND_LABELS[debt_kind]} · ${OWNERSHIP_LABELS[ownership]}` },
        { label: "잔금", value: fmtKrwLabel(principal) },
        { label: "금리 · 방식", value: `연 ${interest_rate}% (${RATE_TYPE_LABELS[rate_type]} · ${REPAYMENT_METHOD_LABELS[repayment_method]})` },
      ];
      if (monthly_payment !== null && monthly_payment > 0) {
        details.push({ label: "월 납입액", value: fmtKrwLabel(monthly_payment) });
      }
      if (payment_day !== null && payment_day >= 1 && payment_day <= 31) {
        details.push({ label: "매월 납입일", value: `${Math.trunc(payment_day)}일` });
      }
      if (due_date) details.push({ label: "만기일", value: due_date });
      if (memo) details.push({ label: "메모", value: memo });

      sink.push({
        draft_id: draftId,
        action,
        badge: action === "create_debt" ? "부채 등록" : "부채 수정",
        title: lender,
        details,
        payload,
      });
      stagedSummaries.push(`${action}: ${lender}`);
      continue;
    }

    if (action === "delete_debt") {
      const debtId = cleanStr(item.id) || cleanStr(item.debt_id);
      const existing = rc.debts.find((d) => String(d.id) === debtId);
      if (!existing) {
        errors.push(`삭제할 부채 id(${debtId || "없음"})를 찾지 못했습니다.`);
        continue;
      }
      sink.push({
        draft_id: draftId,
        action,
        badge: "부채 삭제",
        destructive: true,
        title: cleanStr(existing.lender) || "부채",
        details: [
          { label: "현재 잔금", value: fmtKrwLabel(cleanNum(existing.principal) ?? 0) },
          { label: "주의", value: "연결된 상환 이력도 함께 삭제됩니다." },
        ],
        payload: { debt_id: String(existing.id) },
      });
      stagedSummaries.push(`delete_debt: ${cleanStr(existing.lender)}`);
      continue;
    }

    if (
      action === "change_debt_rate" ||
      action === "record_debt_payment" ||
      action === "adjust_debt"
    ) {
      const debtId = cleanStr(item.id) || cleanStr(item.debt_id);
      const existing = rc.debts.find((d) => String(d.id) === debtId);
      if (!existing) {
        errors.push(`대상 부채 id(${debtId || "없음"})를 찾지 못했습니다.`);
        continue;
      }
      const lender = cleanStr(existing.lender) || "부채";

      if (action === "change_debt_rate") {
        const interest_rate = cleanNum(item.interest_rate);
        if (interest_rate === null || interest_rate < 0) {
          errors.push("변경할 연 이자율(%)이 필요합니다.");
          continue;
        }
        const effective_date = normalizeDateStr(item.effective_date) || rc.todayKst;
        const memo = cleanStr(item.memo);
        const prevRate = cleanNum(existing.interest_rate);
        sink.push({
          draft_id: draftId,
          action,
          badge: "대출 금리 변경",
          title: lender,
          details: [
            {
              label: "연 이자율",
              value: prevRate !== null ? `${prevRate}% → ${interest_rate}%` : `${interest_rate}%`,
            },
            { label: "적용일", value: effective_date },
            ...(memo ? [{ label: "메모", value: memo }] : []),
          ],
          payload: {
            debt_id: String(existing.id),
            interest_rate: String(interest_rate),
            effective_date,
            memo,
          },
        });
        stagedSummaries.push(`change_debt_rate: ${lender} ${interest_rate}%`);
        continue;
      }

      if (action === "record_debt_payment") {
        const amount = cleanNum(item.amount);
        if (amount === null || amount <= 0) {
          errors.push("월 원리금 납부 금액(원)이 필요합니다.");
          continue;
        }
        const tx_date = normalizeDateStr(item.tx_date) || rc.todayKst;
        const memo = cleanStr(item.memo) || "월 원리금 납부";
        sink.push({
          draft_id: draftId,
          action,
          badge: "대출 원리금 납부",
          title: lender,
          details: [
            { label: "납부 금액", value: fmtKrwLabel(amount) },
            { label: "납부일", value: tx_date },
            { label: "현재 잔금", value: fmtKrwLabel(cleanNum(existing.principal) ?? 0) },
            { label: "메모", value: memo },
          ],
          payload: {
            debt_id: String(existing.id),
            amount: String(amount),
            tx_date,
            memo,
          },
        });
        stagedSummaries.push(`record_debt_payment: ${lender} ${amount}`);
        continue;
      }

      if (action === "adjust_debt") {
        const tx_type = cleanStr(item.tx_type) === "increase" ? "increase" : "repayment";
        const amount = cleanNum(item.amount);
        if (amount === null || amount <= 0) {
          errors.push("상환/추가차입 금액(원)이 필요합니다.");
          continue;
        }
        const tx_date = normalizeDateStr(item.tx_date) || rc.todayKst;
        const memo = cleanStr(item.memo);
        const curBal = cleanNum(existing.principal) ?? 0;
        const nextBal =
          tx_type === "increase" ? curBal + amount : Math.max(curBal - amount, 0);
        sink.push({
          draft_id: draftId,
          action,
          badge: tx_type === "increase" ? "대출 추가 차입" : "대출 원금 상환",
          title: lender,
          details: [
            { label: tx_type === "increase" ? "차입 금액" : "상환 원금", value: fmtKrwLabel(amount) },
            { label: "잔금 변화", value: `${fmtKrwLabel(curBal)} → ${fmtKrwLabel(nextBal)}` },
            { label: "일자", value: tx_date },
            ...(memo ? [{ label: "메모", value: memo }] : []),
          ],
          payload: {
            debt_id: String(existing.id),
            tx_type,
            amount: String(amount),
            tx_date,
            memo,
          },
        });
        stagedSummaries.push(`adjust_debt(${tx_type}): ${lender} ${amount}`);
        continue;
      }
    }

    if (action === "create_trade") {
      const rawAccountId = cleanStr(item.account_id);
      const rawInst = cleanStr(item.institution);
      let acct = rawAccountId
        ? rc.accounts.find((a) => String(a.id) === rawAccountId)
        : null;
      if (!acct && rawInst) {
        const q = rawInst.replace(/\s+/g, "").toLowerCase();
        acct =
          rc.accounts.find((a) => {
            const inst = cleanStr(a.institution).replace(/\s+/g, "").toLowerCase();
            return inst && (inst.includes(q) || q.includes(inst));
          }) || null;
      }
      if (!acct) {
        errors.push("매매를 기록할 계좌를 찾지 못했습니다. (account_id 필요)");
        continue;
      }
      const instName = cleanStr(acct.institution);
      if (instName.includes("토스") || instName.includes("한국투자")) {
        errors.push(
          `${instName}은(는) 자동 동기화 계좌입니다. 기록 → 동기화 메뉴를 이용해 주세요.`
        );
        continue;
      }

      const trade_type = cleanStr(item.trade_type) === "sell" ? "sell" : "buy";
      const trade_date = normalizeDateStr(item.trade_date) || rc.todayKst;
      const quantity = cleanNum(item.quantity);
      const price = cleanNum(item.price);
      const fee = cleanNum(item.fee) ?? 0;
      const currency = (
        cleanStr(item.currency) ||
        cleanStr(acct.currency) ||
        "KRW"
      ).toUpperCase();
      const reason = cleanStr(item.reason) || cleanStr(item.memo);

      let ticker = cleanStr(item.ticker).toUpperCase();
      let name = cleanStr(item.name);
      const acctHoldings = rc.holdings.filter(
        (h) => String(h.account_id || "") === String(acct!.id)
      );
      const norm = (s: string) => s.replace(/\s+/g, "").toLowerCase();
      const matchedHolding =
        acctHoldings.find((h) => cleanStr(h.ticker).toUpperCase() === ticker) ||
        acctHoldings.find((h) => {
          const hn = norm(cleanStr(h.name));
          const qn = norm(name || ticker);
          return hn && qn && (hn.includes(qn) || qn.includes(hn));
        }) ||
        null;
      if (matchedHolding) {
        ticker = cleanStr(matchedHolding.ticker).toUpperCase();
        if (!name) name = cleanStr(matchedHolding.name);
      } else if (currency === "KRW" && (!ticker || !looksLikeTicker(ticker))) {
        const lookupName = name || ticker;
        if (lookupName) {
          const found = await naverSearchTicker(lookupName);
          if (found) {
            if (!name) name = lookupName;
            ticker = found;
          }
        }
      }

      if (!ticker) {
        errors.push("매매 종목 티커가 필요합니다.");
        continue;
      }
      if (quantity === null || quantity <= 0) {
        errors.push(`${name || ticker}: 매매 수량이 필요합니다.`);
        continue;
      }
      if (price === null || price < 0) {
        errors.push(`${name || ticker}: 매매 단가가 필요합니다.`);
        continue;
      }

      const totalAmt = quantity * price;
      const isSell = trade_type === "sell";
      const acctLabel = cleanStr(acct.memo)
        ? `${instName} · ${cleanStr(acct.memo)}`
        : instName;

      sink.push({
        draft_id: draftId,
        action,
        badge: isSell ? "매도 기록" : "매수 기록",
        title: name && name !== ticker ? `${name} (${ticker})` : ticker,
        details: [
          { label: "계좌", value: acctLabel },
          { label: "일자", value: trade_date },
          {
            label: isSell ? "매도 수량 · 단가" : "매수 수량 · 단가",
            value: `${quantity.toLocaleString("ko-KR")}주 × ${fmtMoneyLabel(price, currency)}`,
          },
          { label: "거래 금액", value: fmtMoneyLabel(totalAmt, currency) },
          ...(fee > 0 ? [{ label: "수수료", value: fmtMoneyLabel(fee, currency) }] : []),
          ...(reason ? [{ label: "메모", value: reason }] : []),
        ],
        payload: {
          account_id: String(acct.id),
          trade_type,
          ticker,
          name,
          trade_date,
          quantity: String(quantity),
          price: String(price),
          fee: String(fee),
          currency,
          reason,
        },
      });
      stagedSummaries.push(`create_trade(${trade_type}): ${ticker} ${quantity}@${price}`);
      continue;
    }

    if (action === "create_dividend") {
      let ticker = cleanStr(item.ticker).toUpperCase();
      let name = cleanStr(item.name);
      const pay_date = normalizeDateStr(item.pay_date) || rc.todayKst;
      const amount = cleanNum(item.amount);
      const currency = (cleanStr(item.currency) || "KRW").toUpperCase();
      const account_id = cleanStr(item.account_id);
      const memo = cleanStr(item.memo);

      if (currency === "KRW" && (!ticker || !looksLikeTicker(ticker))) {
        const lookupName = name || ticker;
        if (lookupName) {
          const found = await naverSearchTicker(lookupName);
          if (found) {
            if (!name) name = lookupName;
            ticker = found;
          }
        }
      }
      if (!name) name = ticker;

      if (!ticker || amount === null || amount <= 0) {
        errors.push("배당 티커와 금액이 필요합니다.");
        continue;
      }
      const acct = account_id
        ? rc.accounts.find((a) => String(a.id) === account_id)
        : null;
      sink.push({
        draft_id: draftId,
        action,
        badge: "배당 기록",
        title: name !== ticker ? `${name} (${ticker})` : ticker,
        details: [
          { label: "배당금", value: fmtMoneyLabel(amount, currency) },
          { label: "지급일", value: pay_date },
          ...(acct ? [{ label: "계좌", value: cleanStr(acct.institution) }] : []),
          ...(memo ? [{ label: "메모", value: memo }] : []),
        ],
        payload: {
          account_id: acct ? String(acct.id) : "",
          ticker,
          name,
          pay_date,
          amount: String(amount),
          currency,
          memo,
        },
      });
      stagedSummaries.push(`create_dividend: ${ticker} ${amount} ${currency}`);
      continue;
    }

    if (action === "create_account" || action === "update_account") {
      const acctId = cleanStr(item.account_id) || cleanStr(item.id);
      const existing =
        action === "update_account"
          ? rc.accounts.find((a) => String(a.id) === acctId)
          : null;
      if (action === "update_account" && !existing) {
        errors.push(`수정할 계좌 id(${acctId || "없음"})를 찾지 못했습니다.`);
        continue;
      }
      const institution = cleanStr(item.institution) || cleanStr(existing?.institution);
      const rawType = cleanStr(item.account_type) || cleanStr(existing?.account_type) || "brokerage";
      const account_type = ACCOUNT_TYPE_LABELS[rawType] ? rawType : "brokerage";
      const currency = (
        cleanStr(item.currency) || cleanStr(existing?.currency) || "KRW"
      ).toUpperCase();
      const ownership = normalizeOwnership(
        item.ownership,
        cleanStr(existing?.ownership) || rc.speakerOwnership
      );
      const memo = item.memo !== undefined ? cleanStr(item.memo) : cleanStr(existing?.memo);
      if (!institution) {
        errors.push("계좌 금융기관 이름이 필요합니다.");
        continue;
      }
      sink.push({
        draft_id: draftId,
        action,
        badge: action === "create_account" ? "계좌 추가" : "계좌 수정",
        title: `${institution} (${currency})`,
        details: [
          {
            label: "유형 · 소유",
            value: `${ACCOUNT_TYPE_LABELS[account_type]} · ${OWNERSHIP_LABELS[ownership]}`,
          },
          ...(memo ? [{ label: "메모", value: memo }] : []),
        ],
        payload: {
          ...(existing ? { account_id: String(existing.id) } : {}),
          institution,
          account_type,
          currency,
          ownership,
          memo,
        },
      });
      stagedSummaries.push(`${action}: ${institution} (${currency})`);
      continue;
    }

    if (action === "create_cash_flow") {
      const flow_type = cleanStr(item.flow_type) === "income" ? "income" : "expense";
      const category = cleanStr(item.category) || (flow_type === "income" ? "기타수입" : "생활비");
      const amount = cleanNum(item.amount);
      const currency = (cleanStr(item.currency) || "KRW").toUpperCase();
      const flow_date = normalizeDateStr(item.flow_date) || normalizeDateStr(item.tx_date) || rc.todayKst;
      const account_id = cleanStr(item.account_id);
      const memo = cleanStr(item.memo);

      if (amount === null || amount <= 0) {
        errors.push("현금흐름 금액(원)이 필요합니다.");
        continue;
      }
      const acct = account_id
        ? rc.accounts.find((a) => String(a.id) === account_id)
        : null;
      sink.push({
        draft_id: draftId,
        action,
        badge: flow_type === "income" ? "수입 기록" : "지출 기록",
        title: `${category} · ${fmtMoneyLabel(amount, currency)}`,
        details: [
          { label: "구분 · 항목", value: `${flow_type === "income" ? "수입" : "지출"} · ${category}` },
          { label: "금액", value: fmtMoneyLabel(amount, currency) },
          { label: "일자", value: flow_date },
          ...(acct ? [{ label: "계좌", value: cleanStr(acct.institution) }] : []),
          ...(memo ? [{ label: "메모", value: memo }] : []),
        ],
        payload: {
          flow_type,
          category,
          amount: String(amount),
          currency,
          flow_date,
          account_id: acct ? String(acct.id) : "",
          memo,
        },
      });
      stagedSummaries.push(`create_cash_flow(${flow_type}): ${category} ${amount}`);
      continue;
    }

    if (action === "create_calendar_schedule") {
      const title = cleanStr(item.title) || cleanStr(item.name);
      const rawKind = cleanStr(item.schedule_kind) || "tax";
      const schedule_kind = SCHEDULE_KIND_LABELS[rawKind] ? rawKind : "other";
      const rawDir = cleanStr(item.direction) || (schedule_kind === "income" ? "inflow" : "outflow");
      const direction = SCHEDULE_DIRECTION_LABELS[rawDir] ? rawDir : "outflow";
      const amount_krw = cleanNum(item.amount_krw) ?? cleanNum(item.amount) ?? 0;
      const rawRec = cleanStr(item.recurrence) || "yearly";
      const recurrence = SCHEDULE_RECURRENCE_LABELS[rawRec] ? rawRec : "once";
      const event_date = normalizeDateStr(item.event_date) || normalizeDateStr(item.due_date);
      const ownership = normalizeOwnership(item.ownership, "joint");
      const memo = cleanStr(item.memo);

      if (!title || !event_date) {
        errors.push("금융 일정 이름과 날짜(YYYY-MM-DD)가 필요합니다.");
        continue;
      }

      sink.push({
        draft_id: draftId,
        action,
        badge: "금융 일정 추가",
        title,
        details: [
          {
            label: "종류 · 반복",
            value: `${SCHEDULE_KIND_LABELS[schedule_kind]} · ${SCHEDULE_RECURRENCE_LABELS[recurrence]} (${SCHEDULE_DIRECTION_LABELS[direction]})`,
          },
          { label: "일정 날짜", value: event_date },
          ...(amount_krw > 0 ? [{ label: "예상 금액", value: fmtKrwLabel(amount_krw) }] : []),
          { label: "소유", value: OWNERSHIP_LABELS[ownership] },
          ...(memo ? [{ label: "메모", value: memo }] : []),
        ],
        payload: {
          title,
          schedule_kind,
          direction,
          amount_krw: String(Math.max(0, Math.round(amount_krw))),
          recurrence,
          event_date,
          ownership,
          memo,
        },
      });
      stagedSummaries.push(`create_calendar_schedule: ${title} (${event_date})`);
      continue;
    }

    if (action === "delete_calendar_schedule") {
      const id = cleanStr(item.id);
      const existing = rc.calendarSchedules.find((s) => String(s.id) === id);
      if (!existing) {
        errors.push(`삭제할 금융 일정 id(${id || "없음"})를 찾지 못했습니다.`);
        continue;
      }
      sink.push({
        draft_id: draftId,
        action,
        badge: "금융 일정 삭제",
        destructive: true,
        title: cleanStr(existing.title) || "일정",
        details: [
          { label: "날짜", value: normalizeDateStr(existing.event_date) || "-" },
        ],
        payload: { id: String(existing.id) },
      });
      stagedSummaries.push(`delete_calendar_schedule: ${cleanStr(existing.title)}`);
      continue;
    }

    errors.push(`지원하지 않는 기록 액션: ${action}`);
  }

  return {
    ok: stagedSummaries.length > 0 && errors.length === 0,
    staged_count: stagedSummaries.length,
    staged: stagedSummaries,
    ...(errors.length ? { errors } : {}),
  };
}

export const RECORD_TOOL_DECLARATIONS = [
  {
    name: "propose_wealth_records",
    description:
      "예적금·기타자산(부동산/연금/보험/암호화폐)·부채(등록/수정/삭제/금리변경/납부/상환/추가차입)·수기 증권 계좌 매수/매도(신한투자증권 등)·수기 배당·계좌(추가/수정)·현금흐름(수입/지출)·금융 캘린더 일정의 확인 초안 카드를 생성합니다. DB에 직접 쓰지 않으며 사용자가 저장 버튼을 눌러야 반영됩니다.",
    parameters: {
      type: "OBJECT",
      properties: {
        records: {
          type: "ARRAY",
          description: "생성할 기록 초안 목록 (1건 이상)",
          items: {
            type: "OBJECT",
            properties: {
              action: {
                type: "STRING",
                enum: [
                  "create_deposit",
                  "update_deposit",
                  "delete_deposit",
                  "create_other_asset",
                  "update_other_asset",
                  "delete_other_asset",
                  "create_debt",
                  "update_debt",
                  "delete_debt",
                  "change_debt_rate",
                  "record_debt_payment",
                  "adjust_debt",
                  "create_trade",
                  "create_dividend",
                  "create_account",
                  "update_account",
                  "create_cash_flow",
                  "create_calendar_schedule",
                  "delete_calendar_schedule",
                ],
                description: "수행할 기록 작업 종류",
              },
              id: {
                type: "STRING",
                description:
                  "수정·삭제·부채작업 대상의 기존 UUID (WEALTH_CONTEXT에서 선택)",
              },
              institution: { type: "STRING", description: "금융기관명 (예: 하나은행, 국민은행)" },
              name: { type: "STRING", description: "상품명·자산명·종목명" },
              title: { type: "STRING", description: "일정 이름 (create_calendar_schedule)" },
              lender: { type: "STRING", description: "대출명/대출기관 (create_debt/update_debt)" },
              ownership: {
                type: "STRING",
                enum: ["joint", "mine", "spouse"],
                description: "소유자 (joint=공동, mine=정명, spouse=지수)",
              },
              deposit_kind: {
                type: "STRING",
                enum: ["demand", "time", "installment", "subscription", "cma", "other"],
                description: "예적금 종류",
              },
              asset_kind: {
                type: "STRING",
                enum: ["real_estate", "pension", "insurance", "crypto", "other"],
                description: "기타자산 종류",
              },
              debt_kind: {
                type: "STRING",
                enum: ["mortgage", "credit", "card", "student", "jeonse", "other"],
                description: "부채 종류",
              },
              repayment_method: {
                type: "STRING",
                enum: ["equal_payment", "equal_principal", "bullet", "other"],
                description: "상환 방식 (원리금균등/원금균등/만기일시/기타)",
              },
              rate_type: {
                type: "STRING",
                enum: ["variable", "fixed"],
                description: "금리 유형 (변동/고정)",
              },
              payment_day: { type: "INTEGER", description: "매월 납입일 (1~31)" },
              monthly_payment: { type: "NUMBER", description: "대출 월 납입액 (KRW 원)" },
              account_type: {
                type: "STRING",
                enum: ["brokerage", "bank", "loan"],
                description: "계좌 유형",
              },
              flow_type: {
                type: "STRING",
                enum: ["income", "expense"],
                description: "현금흐름 구분 (income=수입, expense=지출)",
              },
              category: {
                type: "STRING",
                description:
                  "현금흐름 항목 (수입: 월급/사업소득/이자/증권입금/예수금이자/기타수입, 지출: 생활비/주거/식비/교통/보험/세금납부/이체/저축/증권출금/기타지출)",
              },
              flow_date: { type: "STRING", description: "현금흐름 일자 YYYY-MM-DD" },
              schedule_kind: {
                type: "STRING",
                enum: ["tax", "insurance", "real_estate", "income", "other"],
                description: "금융 일정 종류",
              },
              direction: {
                type: "STRING",
                enum: ["inflow", "outflow", "info"],
                description: "금융 일정 입출금 구분",
              },
              recurrence: {
                type: "STRING",
                enum: ["once", "monthly", "yearly"],
                description: "금융 일정 반복 주기",
              },
              event_date: { type: "STRING", description: "금융 일정 날짜 YYYY-MM-DD" },
              amount_krw: { type: "NUMBER", description: "금융 일정 예상 금액 (KRW 원)" },
              principal: { type: "NUMBER", description: "예금 원금 또는 부채 잔금 (KRW 원)" },
              original_principal: { type: "NUMBER", description: "최초 대출 원금 (KRW 원)" },
              current_value: { type: "NUMBER", description: "예적금 현재 잔액 (KRW 원)" },
              monthly_amount: { type: "NUMBER", description: "적금/청약 월 납입액 (KRW 원)" },
              value_krw: { type: "NUMBER", description: "기타자산 현재 평가액/시세 (KRW 원)" },
              cost_krw: { type: "NUMBER", description: "기타자산 매수가/취득원가 (KRW 원)" },
              interest_rate: { type: "NUMBER", description: "연 이자율 % (예: 3.8)" },
              start_date: { type: "STRING", description: "가입일/실행일 YYYY-MM-DD" },
              maturity_date: { type: "STRING", description: "만기일 YYYY-MM-DD" },
              balance_as_of: { type: "STRING", description: "현재 잔액 기준일 YYYY-MM-DD" },
              due_date: { type: "STRING", description: "부채 만기일 YYYY-MM-DD" },
              effective_date: { type: "STRING", description: "금리 변경 적용일 YYYY-MM-DD" },
              tx_date: { type: "STRING", description: "납부/상환/차입 일자 YYYY-MM-DD" },
              tx_type: {
                type: "STRING",
                enum: ["repayment", "increase"],
                description: "adjust_debt 유형",
              },
              amount: { type: "NUMBER", description: "납부·상환·차입·배당·현금흐름 금액" },
              trade_type: {
                type: "STRING",
                enum: ["buy", "sell"],
                description: "create_trade 유형",
              },
              trade_date: { type: "STRING", description: "매매 일자 YYYY-MM-DD" },
              quantity: { type: "NUMBER", description: "매매 수량" },
              price: { type: "NUMBER", description: "주당 단가" },
              fee: { type: "NUMBER", description: "매매 수수료 (선택, 기본 0)" },
              reason: { type: "STRING", description: "매매 메모/사유 (선택)" },
              ticker: { type: "STRING", description: "종목 티커 (예: 442570, 005930, SCHD)" },
              pay_date: { type: "STRING", description: "배당 지급일 YYYY-MM-DD" },
              currency: { type: "STRING", description: "통화 코드 (KRW 또는 USD)" },
              account_id: { type: "STRING", description: "연결 계좌 UUID (선택)" },
              memo: { type: "STRING", description: "메모 (선택)" },
            },
            required: ["action"],
          },
        },
      },
      required: ["records"],
    },
  },
];
