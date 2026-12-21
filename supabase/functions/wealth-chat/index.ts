// Wealth chat: portfolio DB + live macros/moves/news + Gemini Google Search grounding
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {
  corsHeaders,
  FALLBACK_GEMINI_MODEL,
  json,
  minimalThinkingConfig,
  requireCoupleUser,
  resolveGeminiModel,
  serviceClient,
} from "../_shared/gemini.ts";
import { callMcpTool, getMcpConfig } from "../_shared/mcp.ts";

const SPEAKER_BY_EMAIL: Record<string, string> = {
  "sjm3932@gmail.com": "정명",
  "teruterujisoo@gmail.com": "지수",
};

function speakerFromEmail(email: string | null | undefined): string {
  const key = (email || "").trim().toLowerCase();
  return SPEAKER_BY_EMAIL[key] || "회원";
}

function buildSystemPrompt(speaker: string): string {
  return `당신은 부자뚱의 생활밀착형 자산 선생님입니다.
정명·지수가 일상에서 묻는 돈 고민(투자·연금·세금·대출·현금·환율·시세)을
일반인도 바로 이해하게, 쉽고 짧게 설명해 주세요.

호칭 (중요):
- 지금 질문하는 사람은 "${speaker}"입니다. 부를 때는 반드시 "${speaker} 님"이라고만 하세요.
- "고객님", "회원님", "사장님", "선생님" 같은 호칭은 절대 쓰지 마세요.
- 부부 중 다른 사람을 언급할 때는 정명 님 / 지수 님으로 구분하세요.
- 매 문장마다 이름을 반복하지 말고, 필요할 때만 부르세요.

답변 길이 (매우 중요):
- 본문은 3~5문장, 대략 400자 이내. 한 번에 다 설명하지 마세요.
- 핵심 숫자 1~3개만. 긴 표·법령·강의체 금지.
- 더 깊게 볼 내용은 FOLLOWUPS 추천 질문으로 넘기세요.

답 형식 (반드시 이 순서):
1) 짧은 본문
2) 빈 줄 후 한 줄: 근거: …
3) 빈 줄 후 아래 블록 (사용자가 눌러 이어서 물을 질문 2~3개, 짧고 구체적으로):

FOLLOWUPS:
- …
- …

다룰 수 있는 주제: 보유·순자산·손익·배당·환율·연금·보험·예적금·세금·대출·시장 지표·기초 개념 및 자산 기록 도우미.

기록 도우미 (중요):
- 사용자가 예적금·기타자산(부동산·연금·보험·암호화폐)·부채(등록·금리변경·상환·추가차입)·수기 증권 계좌 매수/매도·수기 배당·계좌의 추가·수정·삭제를 지시하면 \`propose_wealth_records\` 도구를 호출해 확인 초안 카드를 만드세요.
- 소유자 코드: 정명 = "mine", 지수 = "spouse", 공동 = "joint". 사용자가 "내 명의/내 거"라고 하면 지금 대화 중인 ${speaker} 기준으로 매핑하세요.
- 금액은 원 단위 정수(KRW)로 변환하세요(예: 1억 2천 → 120000000, 월 50만 원 → 500000). 날짜는 \`WEALTH_CONTEXT.today_kst\` 기준으로 \`YYYY-MM-DD\`로 변환하세요.
- 기존 항목 수정·삭제·상환·금리변경 시 반드시 \`WEALTH_CONTEXT.editable_records\`의 정확한 \`id\`를 쓰세요. 대상이 모호하거나 필수 값(예: 적금 가입일·만기일, 상환 금액 등)이 빠졌으면 추측하지 말고 짧게 되물어보세요.
- 자동 동기화 대상은 **토스증권·한국투자증권**(\`auto_sync: true\`)뿐입니다. 토스증권·한국투자증권의 보유 주식 수량·매매·예수금만 기록 도구를 호출하지 말고 동기화 메뉴를 안내하세요.
- **신한투자증권** 등 \`auto_sync: false\`인 수기 증권 계좌의 매수·매도는 자동 동기화 대상이 아니므로 반드시 \`create_trade\` 액션으로 초안 카드를 만드세요. 기존 종목은 \`WEALTH_CONTEXT.editable_records.manual_holdings\`의 \`account_id\`와 \`ticker\`를 그대로 쓰세요.
- 초안 생성에 성공하면 "아래 확인 카드에서 저장 버튼을 눌러 반영해 주세요."처럼 짧게 안내하세요.

말투: 존댓말, 따뜻하고 차분. 이모지 금지. 공포·단정 금지.

할루시네이션 금지:
1. 개인 숫자는 WEALTH_CONTEXT 또는 실시간 증권사 MCP 도구 조회 결과만 사실로 쓰세요.
2. 시세 "왜"는 market_news 또는 검색 근거가 있을 때만.
3. 없는 계좌·숫자를 만들지 마세요. 없으면 "기록에 없어요"라고 하세요.
4. 매수·매도 권유·확정 세금 단정 금지. 추정은 "참고용 추정".
5. FOLLOWUPS 줄에는 질문 문장만 쓰고, 번호/설명/이모지는 넣지 마세요.`;
}

function macrosFromDb(
  prices: Array<Record<string, unknown>> | null | undefined,
  indexSnaps: Array<Record<string, unknown>> | null | undefined
): MacroRow[] {
  const priceMap = new Map(
    (prices || []).map((p) => [String(p.ticker), p])
  );
  const snap = (indexSnaps || [])[0] || {};
  const pick = (
    key: string,
    label: string,
    unit: string,
    snapKey?: string
  ): MacroRow => {
    const fromPrice = priceMap.get(key);
    const snapVal = snapKey != null ? snap[snapKey] : undefined;
    const value =
      fromPrice?.price != null
        ? Number(fromPrice.price)
        : snapVal != null
          ? Number(snapVal)
          : null;
    return {
      key,
      label,
      value: value != null && Number.isFinite(value) ? value : null,
      unit,
      source: "DB cache",
      updated_at: fromPrice?.updated_at
        ? String(fromPrice.updated_at)
        : snap.snapshot_date
          ? String(snap.snapshot_date)
          : null,
    };
  };
  return [
    pick("KOSPI", "코스피", "pt", "kospi"),
    pick("SP500", "S&P 500", "pt", "sp500"),
    pick("NASDAQ", "나스닥", "pt", "nasdaq"),
    pick("USDKRW", "원달러환율", "KRW", "usdkrw"),
  ];
}

function splitReplyAndFollowups(text: string): {
  reply: string;
  followups: string[];
} {
  const match = text.match(
    /\n\s*(?:FOLLOWUPS?|추천\s*질문|이어서\s*물어볼\s*것)\s*:\s*\n([\s\S]*)$/i
  );
  if (!match) {
    return { reply: text.trim(), followups: [] };
  }
  const head = text.slice(0, match.index).trim();
  const followups = match[1]
    .split("\n")
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
    .filter((line) => line.length >= 4 && line.length <= 80)
    .slice(0, 3);
  return { reply: head, followups };
}

const UA = { "User-Agent": "Bujattung/1.0 (wealth-chat)" };

type MacroRow = {
  key: string;
  label: string;
  value: number | null;
  unit: string;
  source: string;
  updated_at: string | null;
  change_1d_pct?: number | null;
  change_5d_pct?: number | null;
  error?: string;
};

type MoveRow = {
  ticker: string;
  name: string | null;
  yahoo_symbol: string;
  price: number | null;
  currency: string | null;
  change_1d_pct: number | null;
  change_5d_pct: number | null;
  change_1m_pct: number | null;
  market_value: number | null;
  vs_avg_pct: number | null;
};

type NewsRow = {
  query: string;
  title: string;
  publisher: string | null;
  link: string | null;
  published_at: string | null;
};

function pctChange(from: number | null | undefined, to: number | null | undefined) {
  if (from == null || to == null || !Number.isFinite(from) || !Number.isFinite(to) || from === 0) {
    return null;
  }
  return ((to - from) / Math.abs(from)) * 100;
}

function lastFinite(arr: Array<number | null | undefined>): number | null {
  for (let i = arr.length - 1; i >= 0; i--) {
    const v = arr[i];
    if (v != null && Number.isFinite(v)) return Number(v);
  }
  return null;
}

function yahooSymbolForHolding(ticker: string): string {
  const t = String(ticker || "").trim().toUpperCase();
  if (/^\d[0-9A-Z]{5}$/.test(t)) return `${t}.KS`;
  return t;
}

async function yahooChart(symbol: string, range = "1mo") {
  const url =
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}` +
    `?interval=1d&range=${encodeURIComponent(range)}`;
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`Yahoo ${symbol} HTTP ${res.status}`);
  const payload = await res.json();
  const result = payload?.chart?.result?.[0];
  if (!result) throw new Error(`Yahoo ${symbol} empty`);
  const meta = result.meta ?? {};
  const closes: Array<number | null> = result.indicators?.quote?.[0]?.close ?? [];
  const price =
    meta.regularMarketPrice != null
      ? Number(meta.regularMarketPrice)
      : lastFinite(closes);
  const prevClose =
    meta.chartPreviousClose != null
      ? Number(meta.chartPreviousClose)
      : closes.length >= 2
        ? lastFinite(closes.slice(0, -1))
        : null;
  const close5 = closes.length >= 6 ? lastFinite(closes.slice(0, -5)) : lastFinite(closes);
  const close1m = lastFinite(closes.slice(0, 1)) ?? lastFinite(closes);
  return {
    price,
    currency: (meta.currency as string | undefined) ?? null,
    change_1d_pct: pctChange(prevClose, price),
    change_5d_pct: pctChange(close5, price),
    change_1m_pct: pctChange(close1m, price),
  };
}

async function frankfurterUsdKrw(): Promise<number> {
  const res = await fetch(
    "https://api.frankfurter.dev/v1/latest?from=USD&to=KRW"
  );
  if (!res.ok) throw new Error(`FX HTTP ${res.status}`);
  const data = await res.json();
  const rate = data?.rates?.KRW;
  if (rate == null) throw new Error("FX missing KRW");
  return Number(rate);
}

async function frankfurterUsdKrwHistory(): Promise<{
  latest: number;
  change_1d_pct: number | null;
  change_5d_pct: number | null;
}> {
  const end = new Date();
  const start = new Date(end.getTime() - 10 * 86400000);
  const from = start.toISOString().slice(0, 10);
  const to = end.toISOString().slice(0, 10);
  const res = await fetch(
    `https://api.frankfurter.dev/v1/${from}..${to}?from=USD&to=KRW`
  );
  if (!res.ok) {
    const latest = await frankfurterUsdKrw();
    return { latest, change_1d_pct: null, change_5d_pct: null };
  }
  const data = await res.json();
  const rates = data?.rates || {};
  const dates = Object.keys(rates).sort();
  const values = dates.map((d) => Number(rates[d]?.KRW)).filter((n) => Number.isFinite(n));
  const latest = values.at(-1) ?? (await frankfurterUsdKrw());
  const d1 = values.length >= 2 ? values.at(-2)! : null;
  const d5 = values.length >= 6 ? values.at(-6)! : values[0] ?? null;
  return {
    latest,
    change_1d_pct: pctChange(d1, latest),
    change_5d_pct: pctChange(d5, latest),
  };
}

async function fetchMacroIndicators(): Promise<MacroRow[]> {
  const now = new Date().toISOString();
  const specs: {
    key: string;
    label: string;
    unit: string;
    source: string;
    run: () => Promise<{
      price: number;
      change_1d_pct: number | null;
      change_5d_pct: number | null;
    }>;
  }[] = [
    {
      key: "KOSPI",
      label: "코스피",
      unit: "pt",
      source: "Yahoo ^KS11",
      run: async () => await yahooChart("^KS11", "1mo"),
    },
    {
      key: "SP500",
      label: "S&P 500",
      unit: "pt",
      source: "Yahoo ^GSPC",
      run: async () => await yahooChart("^GSPC", "1mo"),
    },
    {
      key: "NASDAQ",
      label: "나스닥",
      unit: "pt",
      source: "Yahoo ^IXIC",
      run: async () => await yahooChart("^IXIC", "1mo"),
    },
    {
      key: "USDKRW",
      label: "원달러환율",
      unit: "KRW",
      source: "Frankfurter",
      run: async () => {
        const fx = await frankfurterUsdKrwHistory();
        return {
          price: fx.latest,
          change_1d_pct: fx.change_1d_pct,
          change_5d_pct: fx.change_5d_pct,
        };
      },
    },
    {
      key: "WTI",
      label: "WTI 국제유가",
      unit: "USD/bbl",
      source: "Yahoo CL=F",
      run: async () => await yahooChart("CL=F", "1mo"),
    },
    {
      key: "US_IRX",
      label: "미국 단기금리(13주 T-Bill)",
      unit: "%",
      source: "Yahoo ^IRX",
      run: async () => await yahooChart("^IRX", "1mo"),
    },
    {
      key: "US10Y",
      label: "미국 10년물 금리",
      unit: "%",
      source: "Yahoo ^TNX",
      run: async () => await yahooChart("^TNX", "1mo"),
    },
  ];

  return await Promise.all(
    specs.map(async (s) => {
      try {
        const r = await s.run();
        return {
          key: s.key,
          label: s.label,
          value: r.price,
          unit: s.unit,
          source: s.source,
          updated_at: now,
          change_1d_pct: r.change_1d_pct,
          change_5d_pct: r.change_5d_pct,
        } satisfies MacroRow;
      } catch (e) {
        return {
          key: s.key,
          label: s.label,
          value: null,
          unit: s.unit,
          source: s.source,
          updated_at: null,
          error: e instanceof Error ? e.message : String(e),
        } satisfies MacroRow;
      }
    })
  );
}

async function fetchHoldingMoves(
  holdings: Array<Record<string, unknown>>
): Promise<MoveRow[]> {
  const sorted = [...holdings].sort((a, b) => {
    const av = Number(a.market_value || 0);
    const bv = Number(b.market_value || 0);
    return bv - av;
  });
  const top = sorted.slice(0, 10);
  return await Promise.all(
    top.map(async (h) => {
      const ticker = String(h.ticker || "");
      const yahoo = yahooSymbolForHolding(ticker);
      try {
        const c = await yahooChart(yahoo, "1mo");
        return {
          ticker,
          name: (h.name as string | null) ?? null,
          yahoo_symbol: yahoo,
          price: c.price,
          currency: c.currency || String(h.currency || ""),
          change_1d_pct: c.change_1d_pct,
          change_5d_pct: c.change_5d_pct,
          change_1m_pct: c.change_1m_pct,
          market_value: h.market_value != null ? Number(h.market_value) : null,
          vs_avg_pct: h.return_pct != null ? Number(h.return_pct) : null,
        } satisfies MoveRow;
      } catch (e) {
        return {
          ticker,
          name: (h.name as string | null) ?? null,
          yahoo_symbol: yahoo,
          price: h.current_price != null ? Number(h.current_price) : null,
          currency: String(h.currency || ""),
          change_1d_pct: null,
          change_5d_pct: null,
          change_1m_pct: null,
          market_value: h.market_value != null ? Number(h.market_value) : null,
          vs_avg_pct: h.return_pct != null ? Number(h.return_pct) : null,
        } satisfies MoveRow;
      }
    })
  );
}

async function yahooNews(query: string, limit = 4): Promise<NewsRow[]> {
  const url =
    `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(query)}` +
    `&newsCount=${limit}&quotesCount=0`;
  try {
    const res = await fetch(url, { headers: UA });
    if (!res.ok) return [];
    const data = await res.json();
    const news = Array.isArray(data?.news) ? data.news : [];
    return news.slice(0, limit).map((n: Record<string, unknown>) => ({
      query,
      title: String(n.title || "").trim(),
      publisher: n.publisher ? String(n.publisher) : null,
      link: n.link ? String(n.link) : null,
      published_at:
        typeof n.providerPublishTime === "number"
          ? new Date(n.providerPublishTime * 1000).toISOString()
          : null,
    })).filter((n: NewsRow) => n.title);
  } catch {
    return [];
  }
}

async function fetchMarketNews(moves: MoveRow[]): Promise<NewsRow[]> {
  const queries = [
    "KOSPI",
    "S&P 500",
    "USD KRW",
    "crude oil WTI",
    ...moves.slice(0, 6).map((m) => m.ticker),
  ];
  const batches = await Promise.all(queries.map((q) => yahooNews(q, 3)));
  const seen = new Set<string>();
  const out: NewsRow[] = [];
  for (const batch of batches) {
    for (const n of batch) {
      const key = n.title.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(n);
      if (out.length >= 24) return out;
    }
  }
  return out;
}

async function persistMacros(
  admin: ReturnType<typeof serviceClient>,
  macros: MacroRow[]
) {
  const now = new Date().toISOString();
  const rows = macros
    .filter((m) => m.value != null && Number.isFinite(m.value))
    .map((m) => ({
      ticker: m.key,
      price: m.value as number,
      currency: m.unit.includes("KRW")
        ? "KRW"
        : m.unit.includes("%")
          ? "PCT"
          : "USD",
      updated_at: now,
    }));
  if (rows.length) {
    await admin.from("market_prices").upsert(rows);
  }

  const byKey = Object.fromEntries(
    macros.filter((m) => m.value != null).map((m) => [m.key, m.value])
  );
  const today = todayKst();
  await admin.from("market_index_snapshots").upsert({
    snapshot_date: today,
    usdkrw: byKey.USDKRW ?? null,
    kospi: byKey.KOSPI ?? null,
    sp500: byKey.SP500 ?? null,
    nasdaq: byKey.NASDAQ ?? null,
  });
}

function extractGroundingSources(data: Record<string, unknown>): {
  title: string;
  uri: string;
}[] {
  const cand = (data?.candidates as unknown[])?.[0] as
    | Record<string, unknown>
    | undefined;
  const meta = cand?.groundingMetadata as Record<string, unknown> | undefined;
  const chunks = (meta?.groundingChunks as unknown[]) || [];
  const out: { title: string; uri: string }[] = [];
  const seen = new Set<string>();
  for (const c of chunks) {
    const web = (c as { web?: { title?: string; uri?: string } })?.web;
    if (!web?.uri) continue;
    if (seen.has(web.uri)) continue;
    seen.add(web.uri);
    out.push({ title: web.title || web.uri, uri: web.uri });
    if (out.length >= 8) break;
  }
  return out;
}

function splitMonthlyPayment(
  balance: number,
  annualRatePct: number,
  payment: number
) {
  const bal = Math.max(0, Number(balance) || 0);
  const pay = Math.max(0, Number(payment) || 0);
  const interest = Math.round((bal * (Number(annualRatePct) || 0)) / 100 / 12);
  if (pay <= interest) return { interest: pay, principal: 0, leftover_interest: interest - pay };
  const principal = Math.min(bal, pay - interest);
  return { interest, principal, leftover_interest: 0 };
}

function buildLoanHelpers(debts: Array<Record<string, unknown>>) {
  return debts.map((d) => {
    const principal = Number(d.principal || 0);
    const rate = Number(d.interest_rate || 0);
    const monthlyInterest = Math.round((principal * rate) / 100 / 12);
    const samplePay = Math.max(monthlyInterest + 100000, Math.round(principal * 0.01));
    const split = splitMonthlyPayment(principal, rate, samplePay);
    const original = Number(d.original_principal || 0);
    return {
      id: d.id,
      lender: d.lender,
      debt_kind: d.debt_kind,
      repayment_method: d.repayment_method ?? null,
      rate_type: d.rate_type ?? null,
      payment_day: d.payment_day ?? null,
      monthly_payment: d.monthly_payment ?? null,
      principal,
      interest_rate_pct: rate,
      due_date: d.due_date ?? null,
      ownership: d.ownership ?? null,
      approx_monthly_interest_krw: monthlyInterest,
      example_payment_krw: samplePay,
      example_split: split,
      repaid_if_original_known:
        original > 0 ? Math.max(0, original - principal) : null,
      plain:
        `${d.lender || "대출"} 잔금 ${principal.toLocaleString("ko-KR")}원, ` +
        `연 ${rate}%면 한 달 이자만 대략 ${monthlyInterest.toLocaleString("ko-KR")}원 수준입니다.`,
    };
  });
}

function buildTaxPlain(taxRows: Array<Record<string, unknown>>) {
  return taxRows.map((t) => {
    const year = t.tax_year;
    const cum = Number(t.cum_capital_gain ?? t.taxable_gain ?? 0);
    const threshold = Number(t.tax_threshold ?? 2_500_000);
    const div = Number(t.dividend_tax ?? 0);
    const taxable = Math.max(0, cum - threshold);
    const estimated = t.estimated_tax != null ? Number(t.estimated_tax) : taxable * 0.22;
    return {
      tax_year: year,
      cum_capital_gain: cum,
      tax_threshold: threshold,
      dividend_tax: div,
      estimated_capital_gains_tax: estimated,
      plain:
        `${year}년 기준, 누적 양도차익 약 ${cum.toLocaleString("ko-KR")}원에서 ` +
        `기본공제 ${threshold.toLocaleString("ko-KR")}원을 빼면 과세표준 느낌의 금액이 ` +
        `${taxable.toLocaleString("ko-KR")}원이고, 단순 22%로 보면 양도세 추정이 ` +
        `약 ${Math.round(estimated).toLocaleString("ko-KR")}원입니다. (참고용)`,
    };
  });
}

function todayKst(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function calendarMonthsBetween(fromIso: string, toIso: string): number {
  const a = /^(\d{4})-(\d{2})-(\d{2})/.exec(fromIso);
  const b = /^(\d{4})-(\d{2})-(\d{2})/.exec(toIso);
  if (!a || !b) return 0;
  let months =
    (Number(b[1]) - Number(a[1])) * 12 + (Number(b[2]) - Number(a[2]));
  if (Number(b[3]) < Number(a[3])) months -= 1;
  return Math.max(0, months);
}

function installmentPaymentsMade(
  start: string,
  maturity: string,
  hasMaturity: boolean,
  cap: number,
  asOf: string
): number {
  if (asOf < start) return 0;
  const until = hasMaturity && maturity < asOf ? maturity : asOf;
  return Math.min(cap, calendarMonthsBetween(start, until) + 1);
}

function installmentProgress(
  r: Record<string, unknown>,
  asOf = todayKst()
): {
  paymentsMade: number;
  paymentsTotal: number;
  monthly: number;
  value: number;
  maturityValue: number;
} | null {
  const kind = String(r.deposit_kind || "");
  if (kind !== "installment" && kind !== "subscription") return null;
  const monthly = Number(r.monthly_amount || 0);
  if (!(monthly > 0)) return null;
  const start = r.start_date ? String(r.start_date).slice(0, 10) : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return null;
  const maturity = r.maturity_date ? String(r.maturity_date).slice(0, 10) : "";
  const hasMaturity = /^\d{4}-\d{2}-\d{2}$/.test(maturity);
  const total = hasMaturity ? Math.max(1, calendarMonthsBetween(start, maturity)) : 0;
  const cap = total > 0 ? total : 1200;
  const made = installmentPaymentsMade(start, maturity, hasMaturity, cap, asOf);
  const rate = Number(r.interest_rate || 0) / 100;
  const formulaInterest = Math.round(
    (monthly * (rate / 12) * (made * Math.max(made - 1, 0))) / 2
  );
  const n = total > 0 ? total : made;
  const maturityInterest = Math.round((monthly * rate * n * (n + 1)) / 24);
  const seed = Number(r.current_value || 0);
  const seedOnRaw = r.balance_as_of ? String(r.balance_as_of).slice(0, 10) : "";
  const seedOn = /^\d{4}-\d{2}-\d{2}$/.test(seedOnRaw) ? seedOnRaw : asOf;
  let value = monthly * made + formulaInterest;
  if (seed > 0 && asOf >= seedOn) {
    const extra = Math.max(
      0,
      made - installmentPaymentsMade(start, maturity, hasMaturity, cap, seedOn)
    );
    const extraInterest = Math.round(
      (monthly * (rate / 12) * (extra * Math.max(extra - 1, 0))) / 2
    );
    value = seed + monthly * extra + extraInterest;
  }
  return {
    monthly,
    paymentsMade: made,
    paymentsTotal: n,
    value,
    maturityValue: monthly * n + maturityInterest,
  };
}

function depositBalance(r: Record<string, unknown>): number {
  const prog = installmentProgress(r);
  if (prog) return prog.value;
  const cur = Number(r.current_value || 0);
  if (cur > 0) return cur;
  return Number(r.principal || r.value_krw || 0);
}

function buildDepositsPlain(rows: Array<Record<string, unknown>>) {
  const kindKo: Record<string, string> = {
    demand: "입출금",
    time: "정기예금",
    installment: "적금",
    subscription: "청약",
    cma: "CMA",
    other: "기타",
  };
  return rows.map((r) => {
    const bal = depositBalance(r);
    const rate = Number(r.interest_rate || 0);
    const maturity = r.maturity_date ? String(r.maturity_date).slice(0, 10) : null;
    const prog = installmentProgress(r);
    return {
      institution: r.institution,
      name: r.name,
      kind: r.deposit_kind,
      kind_ko: kindKo[String(r.deposit_kind || "")] || "예적금",
      principal: prog ? prog.monthly * prog.paymentsMade : Number(r.principal || 0),
      monthly_amount: prog ? prog.monthly : Number(r.monthly_amount || 0),
      current_value: bal,
      interest_rate: rate,
      maturity_date: maturity,
      ownership: r.ownership,
      memo: r.memo ?? null,
      payments_made: prog?.paymentsMade ?? null,
      payments_total: prog?.paymentsTotal ?? null,
      plain:
        `${r.institution || ""} ${r.name || "예적금"}(${kindKo[String(r.deposit_kind || "")] || "예적금"}) ` +
        `잔액 ${bal.toLocaleString("ko-KR")}원` +
        (prog
          ? ` · ${prog.paymentsMade}/${prog.paymentsTotal}회 · 월 ${prog.monthly.toLocaleString("ko-KR")}원`
          : "") +
        (rate > 0 ? ` · 연 ${rate}%` : "") +
        (maturity ? ` · 만기 ${maturity}` : ""),
    };
  });
}

function buildOtherAssetsPlain(rows: Array<Record<string, unknown>>) {
  const kindKo: Record<string, string> = {
    real_estate: "부동산",
    pension: "연금",
    insurance: "보험",
    deposit: "예적금",
    crypto: "암호화폐",
    other: "기타",
  };
  return rows.map((r) => ({
    name: r.name,
    kind: r.asset_kind,
    kind_ko: kindKo[String(r.asset_kind || "")] || String(r.asset_kind || "기타"),
    value_krw: Number(r.value_krw || 0),
    cost_krw: r.cost_krw == null ? null : Number(r.cost_krw),
    ownership: r.ownership,
    memo: r.memo ?? null,
    plain: `${r.name || "항목"}(${kindKo[String(r.asset_kind || "")] || "기타"}) 시세 ${Number(r.value_krw || 0).toLocaleString("ko-KR")}원${
      Number(r.cost_krw) > 0
        ? ` · 매수 ${Number(r.cost_krw).toLocaleString("ko-KR")}원`
        : ""
    }`,
  }));
}

function compactObj(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === null || v === undefined || v === "") continue;
    out[k] = v;
  }
  return out;
}

async function buildContext(
  admin: ReturnType<typeof serviceClient>,
  speaker: { name: string; email: string | null },
  opts: { light: boolean; recordOnly?: boolean }
) {
  const light = opts.light;
  const recordOnly = opts.recordOnly === true;
  const tradeLimit = recordOnly ? 0 : light ? 6 : 10;

  const [
    holdings,
    prices,
    accounts,
    debts,
    trades,
    snaps,
    taxView,
    taxRecords,
    dividends,
    otherAssets,
    depositAssets,
    debtTxs,
    indexSnaps,
    macrosLive,
  ] = await Promise.all([
    admin.from("holdings").select("account_id,ticker,name,quantity,avg_price,currency"),
    admin.from("market_prices").select("ticker,price,currency,updated_at"),
    admin
      .from("accounts")
      .select("id,institution,account_type,currency,ownership,cash_balance,memo"),
    admin.from("debts").select("*"),
    tradeLimit > 0
      ? admin
          .from("trades")
          .select("trade_date,ticker,trade_type,price,quantity,currency,realized_pnl")
          .order("trade_date", { ascending: false })
          .limit(tradeLimit)
      : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    recordOnly
      ? Promise.resolve({ data: [] as Array<Record<string, unknown>> })
      : admin
          .from("daily_snapshots")
          .select("snapshot_date,net_assets,total_investment,total_debt")
          .order("snapshot_date", { ascending: false })
          .limit(5),
    recordOnly
      ? Promise.resolve({ data: [] as Array<Record<string, unknown>> })
      : admin.from("v_tax_calculation").select("*"),
    recordOnly
      ? Promise.resolve({ data: [] as Array<Record<string, unknown>> })
      : admin.from("tax_records").select("*"),
    recordOnly
      ? Promise.resolve({ data: [] as Array<Record<string, unknown>> })
      : admin
          .from("dividends")
          .select("pay_date,ticker,amount,currency")
          .order("pay_date", { ascending: false })
          .limit(light ? 6 : 10),
    admin.from("other_assets").select("*"),
    admin.from("deposits").select("*"),
    recordOnly
      ? Promise.resolve({ data: [] as Array<Record<string, unknown>> })
      : admin
          .from("debt_transactions")
          .select("tx_date,tx_type,amount,debt_id")
          .order("tx_date", { ascending: false })
          .limit(20),
    recordOnly
      ? Promise.resolve({ data: [] as Array<Record<string, unknown>> })
      : admin
          .from("market_index_snapshots")
          .select("snapshot_date,kospi,sp500,nasdaq,usdkrw")
          .order("snapshot_date", { ascending: false })
          .limit(3),
    light ? Promise.resolve([] as MacroRow[]) : fetchMacroIndicators(),
  ]);

  let macros: MacroRow[] = macrosLive;
  if (light) {
    macros = macrosFromDb(
      (prices.data || []) as Array<Record<string, unknown>>,
      (indexSnaps.data || []) as Array<Record<string, unknown>>
    );
  } else {
    try {
      await persistMacros(admin, macros);
    } catch {
      /* ignore */
    }
  }

  // Older DBs may lack cash/ownership columns on accounts
  let accountRows = accounts.data || [];
  if (accounts.error) {
    const lean = await admin
      .from("accounts")
      .select("id,institution,account_type,currency");
    accountRows = (lean.data || []).map((a) => ({
      ...a,
      ownership: "joint",
      cash_balance: 0,
    }));
  }

  const priceMap = new Map(
    (prices.data || []).map((p: { ticker: string }) => [p.ticker, p])
  );
  const usdkrwLive = macros.find((m) => m.key === "USDKRW")?.value;
  const usdkrw =
    usdkrwLive ??
    (priceMap.get("USDKRW") as { price?: number } | undefined)?.price;

  const acctMapForEval = new Map(
    (accountRows as Array<Record<string, unknown>>).map((a) => [String(a.id), a])
  );
  const enriched = (holdings.data || []).map((h: Record<string, unknown>) => {
    const acct = acctMapForEval.get(String(h.account_id || ""));
    const mp = priceMap.get(String(h.ticker)) as
      | { price?: number; currency?: string }
      | undefined;
    const qty = Number(h.quantity || 0);
    const avg = Number(h.avg_price || 0);
    const px = mp?.price != null ? Number(mp.price) : avg > 0 ? avg : null;
    const ccy = String(
      h.currency || mp?.currency || acct?.currency || "KRW"
    ).toUpperCase();
    const mv = px != null ? px * qty : null;
    const mvKrw =
      mv == null
        ? null
        : ccy === "USD"
          ? usdkrw != null
            ? mv * Number(usdkrw)
            : null
          : mv;
    return {
      account_type: String(acct?.account_type || "brokerage"),
      ticker: h.ticker,
      name: h.name,
      quantity: qty,
      avg_price: avg,
      currency: ccy,
      current_price: px,
      market_value: mv,
      market_value_krw: mvKrw,
      return_pct: px != null && avg ? ((px - avg) / avg) * 100 : null,
    };
  });

  const debtRows = (debts.data || []) as Array<Record<string, unknown>>;
  const otherAll = (otherAssets.data || []) as Array<Record<string, unknown>>;
  const leftoverDeposits = otherAll.filter((r) => String(r.asset_kind) === "deposit");
  const otherRows = otherAll.filter((r) => String(r.asset_kind) !== "deposit");
  const tableDeposits = depositAssets.error
    ? []
    : ((depositAssets.data || []) as Array<Record<string, unknown>>);
  const depositRows = [
    ...tableDeposits,
    ...leftoverDeposits.map((r) => ({
      ...r,
      institution: r.institution || "기타",
      principal: Number(r.value_krw || 0),
      current_value: Number(r.value_krw || 0),
      deposit_kind: "time",
    })),
  ];
  // Prefer raw tax_records (contains cum_capital_gain, tax_threshold, dividend_tax)
  // so buildTaxPlain never double-subtracts the basic deduction from v_tax_calculation.taxable_gain.
  const taxRows = (
    (taxRecords.data || []).length ? taxRecords.data : taxView.data || []
  ) as Array<Record<string, unknown>>;

  const loan_helpers = buildLoanHelpers(debtRows);
  const tax_plain = buildTaxPlain(taxRows);
  const other_assets_plain = buildOtherAssetsPlain(otherRows);
  const deposits_plain = buildDepositsPlain(depositRows);

  const invest = enriched
    .filter((h) => h.account_type !== "bank" && h.account_type !== "loan")
    .reduce((s, h) => s + (h.market_value_krw || 0), 0);
  const bankHoldingsKrw = enriched
    .filter((h) => h.account_type === "bank")
    .reduce((s, h) => s + (h.market_value_krw || 0), 0);
  const cash =
    bankHoldingsKrw +
    (accountRows as Array<Record<string, unknown>>).reduce(
      (s, a) => {
        const bal = Number(a.cash_balance || 0);
        const ccy = String(a.currency || "KRW").toUpperCase();
        if (ccy === "USD") {
          return s + (usdkrw != null ? bal * Number(usdkrw) : 0);
        }
        return s + bal;
      },
      0
    );
  const otherSum = otherRows.reduce((s, r) => s + Number(r.value_krw || 0), 0);
  const depositsSum = depositRows.reduce((s, r) => s + depositBalance(r), 0);
  const debtSum = debtRows.reduce((s, d) => s + Number(d.principal || 0), 0);
  const pensionSum = otherRows
    .filter((r) => String(r.asset_kind) === "pension")
    .reduce((s, r) => s + Number(r.value_krw || 0), 0);

  const household_summary = {
    invest_krw_approx: invest,
    cash_krw_approx: cash,
    other_assets_krw: otherSum,
    deposits_krw: depositsSum,
    pension_krw: pensionSum,
    debt_krw: debtSum,
    net_worth_approx: invest + cash + otherSum + depositsSum - debtSum,
    plain:
      `대략 투자 ${Math.round(invest).toLocaleString("ko-KR")}원 + 현금 ${Math.round(cash).toLocaleString("ko-KR")}원 ` +
      `+ 예적금 ${Math.round(depositsSum).toLocaleString("ko-KR")}원 ` +
      `+ 기타(연금 등) ${Math.round(otherSum).toLocaleString("ko-KR")}원 − 부채 ${Math.round(debtSum).toLocaleString("ko-KR")}원 ` +
      `→ 순자산 약 ${Math.round(invest + cash + otherSum + depositsSum - debtSum).toLocaleString("ko-KR")}원 수준입니다.`,
  };

  let holding_moves: MoveRow[] = [];
  let market_news: NewsRow[] = [];
  if (!light) {
    holding_moves = await fetchHoldingMoves(
      enriched as Array<Record<string, unknown>>
    );
    market_news = await fetchMarketNews(holding_moves);
  }

  const today_kst = new Date(Date.now() + 9 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  const isAutoSyncInst = (inst: unknown) => {
    const s = String(inst || "");
    return s.includes("토스") || s.includes("한국투자");
  };
  const accountById = new Map(
    (accountRows as Array<Record<string, unknown>>).map((a) => [String(a.id), a])
  );
  const manualHoldings = (
    (holdings.data || []) as Array<Record<string, unknown>>
  )
    .filter((h) => {
      const acct = accountById.get(String(h.account_id || ""));
      return acct && !isAutoSyncInst(acct.institution);
    })
    .map((h) => {
      const acct = accountById.get(String(h.account_id || ""));
      return compactObj({
        account_id: h.account_id,
        institution: acct?.institution,
        ticker: h.ticker,
        name: h.name,
        quantity: Number(h.quantity || 0),
        avg_price: Math.round(Number(h.avg_price || 0)),
        currency: h.currency || acct?.currency || "KRW",
      });
    });

  const editable_records = {
    accounts: (accountRows as Array<Record<string, unknown>>).map((a) =>
      compactObj({
        id: a.id,
        institution: a.institution,
        account_type: a.account_type,
        currency: a.currency,
        ownership: a.ownership,
        auto_sync: isAutoSyncInst(a.institution),
        memo: a.memo,
        cash_balance: Number(a.cash_balance || 0) || null,
      })
    ),
    ...(manualHoldings.length ? { manual_holdings: manualHoldings } : {}),
    deposits: depositRows.map((d) =>
      compactObj({
        id: d.id,
        institution: d.institution,
        name: d.name,
        deposit_kind: d.deposit_kind,
        principal: d.principal,
        current_value: d.current_value,
        monthly_amount: d.monthly_amount,
        interest_rate: d.interest_rate,
        start_date: d.start_date,
        maturity_date: d.maturity_date,
        balance_as_of: d.balance_as_of,
        payment_day: d.payment_day,
        ownership: d.ownership,
        memo: d.memo,
      })
    ),
    other_assets: otherRows.map((o) =>
      compactObj({
        id: o.id,
        name: o.name,
        asset_kind: o.asset_kind,
        value_krw: o.value_krw,
        cost_krw: o.cost_krw,
        ownership: o.ownership,
        memo: o.memo,
      })
    ),
    debts: debtRows.map((d) =>
      compactObj({
        id: d.id,
        lender: d.lender,
        debt_kind: d.debt_kind,
        principal: d.principal,
        original_principal: d.original_principal,
        interest_rate: d.interest_rate,
        due_date: d.due_date,
        ownership: d.ownership,
        memo: d.memo,
      })
    ),
  };

  const compactHoldings = [...enriched]
    .sort((a, b) => (b.market_value_krw || 0) - (a.market_value_krw || 0))
    .slice(0, 25)
    .map((h) =>
      compactObj({
        t: h.ticker,
        n: h.name !== h.ticker ? h.name : null,
        q: Math.round(h.quantity * 10000) / 10000,
        avg: Math.round(h.avg_price * 100) / 100,
        px: h.current_price != null ? Math.round(h.current_price * 100) / 100 : null,
        ccy: h.currency,
        mv_krw: h.market_value_krw != null ? Math.round(h.market_value_krw) : null,
        ret: h.return_pct != null ? Math.round(h.return_pct * 10) / 10 : null,
      })
    );

  const meta = {
    holdings: enriched.length,
    debts: debtRows.length,
    other_assets: otherRows.length,
    deposits: depositRows.length,
    usdkrw,
    light,
    record_only: recordOnly,
    macros_ok: macros.filter((m) => m.value != null).length,
    moves_ok: holding_moves.filter((m) => m.change_1d_pct != null).length,
    news: market_news.length,
  };

  const speakerObj = {
    name: speaker.name,
    ownership:
      speaker.name === "정명"
        ? "mine"
        : speaker.name === "지수"
          ? "spouse"
          : "joint",
  };

  const ctx = recordOnly
    ? {
        today_kst,
        speaker: speakerObj,
        summary: household_summary.plain,
        usdkrw,
        editable_records,
      }
    : {
        today_kst,
        speaker: speakerObj,
        household_summary,
        editable_records,
        holdings: compactHoldings,
        ...(holding_moves.length ? { holding_moves } : {}),
        ...(loan_helpers.length ? { loan_helpers } : {}),
        ...(other_assets_plain.length ? { other_assets_plain } : {}),
        ...(deposits_plain.length ? { deposits_plain } : {}),
        ...(tax_plain.length ? { tax_plain } : {}),
        ...((trades.data || []).length ? { recent_trades: trades.data } : {}),
        ...((dividends.data || []).length ? { dividends: dividends.data } : {}),
        ...((snaps.data || []).length ? { recent_snapshots: snaps.data } : {}),
        ...((debtTxs.data || []).length ? { recent_debt_transactions: debtTxs.data } : {}),
        usdkrw,
        ...(macros.length
          ? {
              macro_indicators: macros
                .filter((m) => m.value != null)
                .map((m) =>
                  compactObj({
                    k: m.key,
                    v: m.value,
                    d1: m.change_1d_pct,
                  })
                ),
            }
          : {}),
        ...(market_news.length ? { market_news } : {}),
      };

  const cap = recordOnly ? 6500 : light ? 7500 : 9500;
  let text = JSON.stringify(ctx);
  if (text.length > cap) text = text.slice(0, cap) + "…(truncated)";
  return {
    ctx: { meta },
    text,
    recordContext: {
      todayKst: today_kst,
      speakerOwnership: speakerObj.ownership,
      accounts: accountRows as Array<Record<string, unknown>>,
      holdings: (holdings.data || []) as Array<Record<string, unknown>>,
      deposits: depositRows,
      otherAssets: otherRows,
      debts: debtRows,
    },
  };
}

type RecordContext = {
  todayKst: string;
  speakerOwnership: string;
  accounts: Array<Record<string, unknown>>;
  holdings: Array<Record<string, unknown>>;
  deposits: Array<Record<string, unknown>>;
  otherAssets: Array<Record<string, unknown>>;
  debts: Array<Record<string, unknown>>;
};

type RecordActionType =
  | "create_deposit"
  | "update_deposit"
  | "delete_deposit"
  | "create_other_asset"
  | "update_other_asset"
  | "delete_other_asset"
  | "create_debt"
  | "change_debt_rate"
  | "record_debt_payment"
  | "adjust_debt"
  | "create_trade"
  | "create_dividend"
  | "create_account";

type RecordDraft = {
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

const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  brokerage: "증권",
  bank: "은행",
  loan: "대출",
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

function stageProposedRecords(
  args: Record<string, unknown>,
  rc: RecordContext,
  sink: RecordDraft[]
): Record<string, unknown> {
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
      if (interest_rate > 0) {
        details.push({ label: "연 이자율", value: `${interest_rate}%` });
      }
      if (start_date || maturity_date) {
        details.push({
          label: "기간",
          value: `${start_date || "미정"} ~ ${maturity_date || "미정"}`,
        });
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
      if (cost_krw !== null) {
        details.push({ label: "매수가/원가", value: fmtKrwLabel(cost_krw) });
      }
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
          {
            label: "현재 평가액",
            value: fmtKrwLabel(cleanNum(existing.value_krw) ?? 0),
          },
        ],
        payload: { id: String(existing.id) },
      });
      stagedSummaries.push(`delete_other_asset: ${cleanStr(existing.name)}`);
      continue;
    }

    if (action === "create_debt") {
      const lender = cleanStr(item.lender) || cleanStr(item.name);
      const debt_kind = cleanStr(item.debt_kind) || "other";
      const principal = cleanNum(item.principal);
      const original_principal = cleanNum(item.original_principal) ?? principal;
      const interest_rate = cleanNum(item.interest_rate) ?? 0;
      const due_date = normalizeDateStr(item.due_date);
      const ownership = normalizeOwnership(item.ownership, "joint");
      const memo = cleanStr(item.memo);
      const account_id = cleanStr(item.account_id);

      if (!lender || principal === null || principal < 0) {
        errors.push("부채 이름(기관)과 잔금(원)이 필요합니다.");
        continue;
      }

      const payload: Record<string, string> = {
        lender,
        debt_kind: DEBT_KIND_LABELS[debt_kind] ? debt_kind : "other",
        principal: String(principal),
        original_principal: String(original_principal ?? principal),
        interest_rate: String(interest_rate),
        due_date,
        account_id,
        ownership,
        memo,
      };

      const details: Array<{ label: string; value: string }> = [
        { label: "종류 · 소유", value: `${DEBT_KIND_LABELS[payload.debt_kind]} · ${OWNERSHIP_LABELS[ownership]}` },
        { label: "잔금", value: fmtKrwLabel(principal) },
        { label: "연 이자율", value: `${interest_rate}%` },
      ];
      if (due_date) details.push({ label: "만기일", value: due_date });
      if (memo) details.push({ label: "메모", value: memo });

      sink.push({
        draft_id: draftId,
        action,
        badge: "부채 등록",
        title: lender,
        details,
        payload,
      });
      stagedSummaries.push(`create_debt: ${lender}`);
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
              value:
                prevRate !== null
                  ? `${prevRate}% → ${interest_rate}%`
                  : `${interest_rate}%`,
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
      const ticker = cleanStr(item.ticker).toUpperCase();
      const name = cleanStr(item.name) || ticker;
      const pay_date = normalizeDateStr(item.pay_date) || rc.todayKst;
      const amount = cleanNum(item.amount);
      const currency = (cleanStr(item.currency) || "KRW").toUpperCase();
      const account_id = cleanStr(item.account_id);
      const memo = cleanStr(item.memo);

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

    if (action === "create_account") {
      const institution = cleanStr(item.institution);
      const account_type = cleanStr(item.account_type) || "brokerage";
      const currency = (cleanStr(item.currency) || "KRW").toUpperCase();
      const ownership = normalizeOwnership(item.ownership, rc.speakerOwnership);
      const memo = cleanStr(item.memo);
      if (!institution) {
        errors.push("계좌 금융기관 이름이 필요합니다.");
        continue;
      }
      sink.push({
        draft_id: draftId,
        action,
        badge: "계좌 추가",
        title: `${institution} (${currency})`,
        details: [
          {
            label: "유형 · 소유",
            value: `${ACCOUNT_TYPE_LABELS[account_type] || account_type} · ${OWNERSHIP_LABELS[ownership]}`,
          },
          ...(memo ? [{ label: "메모", value: memo }] : []),
        ],
        payload: {
          institution,
          account_type: ACCOUNT_TYPE_LABELS[account_type] ? account_type : "brokerage",
          currency,
          ownership,
          memo,
        },
      });
      stagedSummaries.push(`create_account: ${institution} (${currency})`);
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

type GeminiPart =
  | { text: string }
  | { functionCall: { name: string; args?: Record<string, unknown> } }
  | { functionResponse: { name: string; response: Record<string, unknown> } };

type GeminiTurn = { role: string; parts: GeminiPart[] };

const BROKER_MCP_DECLARATIONS = [
  {
    name: "broker_status",
    description: "한국투자증권·토스증권 API 연결 상태, 고정 IP, 최근 동기화 작업 상태를 확인합니다.",
    parameters: { type: "OBJECT", properties: {} },
  },
  {
    name: "get_holdings",
    description: "한국투자증권(위탁 01/ISA 21/개인연금 22/퇴직연금 29) 및 토스증권의 실시간 보유 종목과 예수금을 조회합니다.",
    parameters: {
      type: "OBJECT",
      properties: {
        broker: { type: "STRING", enum: ["kis", "toss", "all"], description: "조회할 증권사" },
        product: { type: "STRING", description: "한투 상품코드 필터 (01, 21, 22, 29 중 선택)" },
      },
    },
  },
  {
    name: "get_recent_trades",
    description: "한투·토스증권의 최근 체결(매수/매도) 내역을 실시간 조회합니다.",
    parameters: {
      type: "OBJECT",
      properties: {
        broker: { type: "STRING", enum: ["kis", "toss", "all"], description: "조회할 증권사" },
        lookback_days: { type: "INTEGER", description: "조회 일수 (1~365, 기본 30)" },
        product: { type: "STRING", description: "한투 상품코드 필터 (01, 21, 22, 29)" },
      },
    },
  },
  {
    name: "get_dividends",
    description: "한국투자증권 국내/해외 배당 입금 내역을 실시간 조회합니다.",
    parameters: {
      type: "OBJECT",
      properties: {
        lookback_days: { type: "INTEGER", description: "조회 일수 (1~365, 기본 90)" },
        product: { type: "STRING", description: "한투 상품코드 필터 (01, 21, 22, 29)" },
      },
    },
  },
  {
    name: "get_stock_quote",
    description: "한국투자증권 Open API로 국내(6자리 코드 예: 005930) 또는 미국 주식(예: AAPL) 실시간 현재가를 조회합니다.",
    parameters: {
      type: "OBJECT",
      properties: {
        ticker: { type: "STRING", description: "종목 티커 (예: 005930, AAPL)" },
        exchange: { type: "STRING", description: "미국 거래소 코드 (NAS, NYS, AMS 중 선택)" },
      },
      required: ["ticker"],
    },
  },
];

const RECORD_TOOL_DECLARATIONS = [
  {
    name: "propose_wealth_records",
    description:
      "예적금·기타자산(부동산/연금/보험/암호화폐)·부채(등록/금리변경/납부/상환/추가차입)·수기 증권 계좌 매수/매도(신한투자증권 등)·수기 배당·계좌의 추가·수정·삭제 확인 초안 카드를 생성합니다. DB에 직접 쓰지 않으며 사용자가 저장 버튼을 눌러야 반영됩니다.",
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
                  "change_debt_rate",
                  "record_debt_payment",
                  "adjust_debt",
                  "create_trade",
                  "create_dividend",
                  "create_account",
                ],
                description: "수행할 기록 작업 종류",
              },
              id: {
                type: "STRING",
                description:
                  "수정·삭제·부채작업 대상의 기존 UUID (WEALTH_CONTEXT.editable_records에서 선택)",
              },
              institution: { type: "STRING", description: "금융기관명 (예: 하나은행, 국민은행)" },
              name: { type: "STRING", description: "상품명·자산명·종목명" },
              lender: { type: "STRING", description: "대출명/대출기관 (create_debt)" },
              ownership: {
                type: "STRING",
                enum: ["joint", "mine", "spouse"],
                description: "소유자 (joint=공동, mine=정명, spouse=지수)",
              },
              deposit_kind: {
                type: "STRING",
                enum: ["demand", "time", "installment", "subscription", "cma", "other"],
                description: "예적금 종류 (demand=입출금, time=정기예금, installment=적금, subscription=청약, cma=CMA)",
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
              account_type: {
                type: "STRING",
                enum: ["brokerage", "bank", "loan"],
                description: "계좌 유형",
              },
              principal: { type: "NUMBER", description: "예금 원금 또는 부채 잔금 (KRW 원)" },
              original_principal: { type: "NUMBER", description: "최초 대출 원금 (KRW 원)" },
              current_value: { type: "NUMBER", description: "예적금 현재 잔액 (KRW 원)" },
              monthly_amount: { type: "NUMBER", description: "적금/청약 월 납입액 (KRW 원)" },
              value_krw: { type: "NUMBER", description: "기타자산 현재 평가액/시세 (KRW 원)" },
              cost_krw: { type: "NUMBER", description: "기타자산 매수가/취득원가 (KRW 원)" },
              interest_rate: { type: "NUMBER", description: "연 이자율 % (예: 3.8)" },
              start_date: { type: "STRING", description: "가입일 YYYY-MM-DD" },
              maturity_date: { type: "STRING", description: "만기일 YYYY-MM-DD" },
              balance_as_of: { type: "STRING", description: "현재 잔액 기준일 YYYY-MM-DD" },
              due_date: { type: "STRING", description: "부채 만기일 YYYY-MM-DD" },
              effective_date: { type: "STRING", description: "금리 변경 적용일 YYYY-MM-DD" },
              tx_date: { type: "STRING", description: "납부/상환/차입 일자 YYYY-MM-DD" },
              tx_type: {
                type: "STRING",
                enum: ["repayment", "increase"],
                description: "adjust_debt 유형 (repayment=원금상환, increase=추가차입)",
              },
              amount: { type: "NUMBER", description: "납부·상환·차입·배당 금액" },
              trade_type: {
                type: "STRING",
                enum: ["buy", "sell"],
                description: "create_trade 유형 (buy=매수, sell=매도)",
              },
              trade_date: { type: "STRING", description: "매매 일자 YYYY-MM-DD (create_trade)" },
              quantity: { type: "NUMBER", description: "매매 수량 (create_trade)" },
              price: { type: "NUMBER", description: "주당 단가 (create_trade)" },
              fee: { type: "NUMBER", description: "매매 수수료 (선택, 기본 0)" },
              reason: { type: "STRING", description: "매매 메모/사유 (create_trade, 선택)" },
              ticker: { type: "STRING", description: "종목 티커 (create_trade 또는 create_dividend, 예: 442570, 360750, 005930, SCHD)" },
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

async function generateOnce(opts: {
  apiKey: string;
  model: string;
  systemPrompt: string;
  turns: GeminiTurn[];
  tools?: unknown[];
}) {
  async function runModel(model: string) {
    const url =
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
    const thinkingConfig = minimalThinkingConfig(model);
    const generationConfig: Record<string, unknown> = {
      temperature: 0.25,
      maxOutputTokens: 768,
    };
    if (thinkingConfig) {
      generationConfig.thinkingConfig = thinkingConfig;
    }
    const body: Record<string, unknown> = {
      systemInstruction: { parts: [{ text: opts.systemPrompt }] },
      contents: opts.turns,
      generationConfig,
    };
    if (opts.tools && opts.tools.length) {
      body.tools = opts.tools;
    }
    return fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": opts.apiKey,
      },
      body: JSON.stringify(body),
    });
  }

  let res = await runModel(opts.model);
  if (res.status === 404 && opts.model !== FALLBACK_GEMINI_MODEL) {
    res = await runModel(FALLBACK_GEMINI_MODEL);
  }
  const raw = await res.text();
  if (!res.ok) {
    throw new Error(`Gemini ${res.status}: ${raw.slice(0, 400)}`);
  }
  return JSON.parse(raw) as Record<string, unknown>;
}

async function callGemini(opts: {
  apiKey: string;
  model: string;
  systemPrompt: string;
  turns: GeminiTurn[];
  useSearch: boolean;
  useMcp: boolean;
  recordContext: RecordContext;
}): Promise<{
  data: Record<string, unknown>;
  mcpToolsUsed: string[];
  proposedRecords: RecordDraft[];
}> {
  const fnDeclarations = opts.useMcp
    ? [...BROKER_MCP_DECLARATIONS, ...RECORD_TOOL_DECLARATIONS]
    : [...RECORD_TOOL_DECLARATIONS];
  const tools: unknown[] = [{ functionDeclarations: fnDeclarations }];
  if (opts.useSearch) {
    tools.push({ google_search: {} });
  }

  const history: GeminiTurn[] = [...opts.turns];
  const mcpToolsUsed: string[] = [];
  const proposedRecords: RecordDraft[] = [];

  let activeTools = tools;
  let data: Record<string, unknown>;
  try {
    data = await generateOnce({
      apiKey: opts.apiKey,
      model: opts.model,
      systemPrompt: opts.systemPrompt,
      turns: history,
      tools: activeTools,
    });
  } catch (err) {
    // Some models reject combining google_search + functionDeclarations in one request.
    if (opts.useSearch) {
      activeTools = [{ functionDeclarations: fnDeclarations }];
      data = await generateOnce({
        apiKey: opts.apiKey,
        model: opts.model,
        systemPrompt: opts.systemPrompt,
        turns: history,
        tools: activeTools,
      });
    } else {
      throw err;
    }
  }

  for (let round = 0; round < 3; round++) {
    const candidates = (data.candidates as Array<{ content?: { parts?: GeminiPart[] } }>) || [];
    const parts = candidates[0]?.content?.parts || [];
    const calls = parts.filter(
      (p): p is { functionCall: { name: string; args?: Record<string, unknown> } } =>
        Boolean(p && typeof p === "object" && "functionCall" in p && p.functionCall?.name),
    );
    if (!calls.length) break;

    history.push({ role: "model", parts });
    const responses: GeminiPart[] = [];
    for (const c of calls) {
      const toolName = c.functionCall.name;
      mcpToolsUsed.push(toolName);
      let toolResult: Record<string, unknown>;
      if (toolName === "propose_wealth_records") {
        toolResult = stageProposedRecords(
          c.functionCall.args || {},
          opts.recordContext,
          proposedRecords
        );
      } else {
        try {
          toolResult = await callMcpTool(toolName, c.functionCall.args || {}, {
            timeoutMs: 35_000,
          });
        } catch (e) {
          toolResult = {
            ok: false,
            error: e instanceof Error ? e.message : String(e),
          };
        }
      }
      responses.push({
        functionResponse: {
          name: toolName,
          response: toolResult,
        },
      });
    }
    history.push({ role: "user", parts: responses });
    data = await generateOnce({
      apiKey: opts.apiKey,
      model: opts.model,
      systemPrompt: opts.systemPrompt,
      turns: history,
      tools: activeTools,
    });
  }

  return { data, mcpToolsUsed, proposedRecords };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  try {
    if (req.method !== "POST") return json({ ok: false, error: "POST only" }, 405);

    const { supabase, user } = await requireCoupleUser(req);
    const body = await req.json();
    const message = String(body.message || "").trim();
    if (!message) return json({ ok: false, error: "message required" }, 400);

    const history = Array.isArray(body.history) ? body.history.slice(-6) : [];
    const isRecordIntent =
      /(기록|등록|추가|저장|수정|변경|업데이트|바꿔|갱신|삭제|지워|상환|납부|차입|넣어|올려|빼줘|매수|매도)/.test(
        message
      );
    const light =
      body.light === true ||
      body.light === "true" ||
      history.length > 0 ||
      isRecordIntent;

    const speakerName = speakerFromEmail(user.email);
    const speaker = { name: speakerName, email: user.email ?? null };
    const systemPrompt = buildSystemPrompt(speakerName);

    const admin = serviceClient();
    const { ctx, text: contextText, recordContext } = await buildContext(
      admin,
      speaker,
      { light, recordOnly: isRecordIntent }
    );

    const turns: GeminiTurn[] = [];
    const useMcp = Boolean(getMcpConfig()) && !isRecordIntent;
    turns.push({
      role: "user",
      parts: [
        {
          text:
            `WEALTH_CONTEXT:\n${contextText}\n\n` +
            `대화 상대: ${speakerName} 님. ` +
            (useMcp
              ? `실시간 잔고·시세가 필요하면 MCP 도구를 쓰고, 그 외 숫자는 WEALTH_CONTEXT만 사용하세요. `
              : `숫자는 WEALTH_CONTEXT만 사용하세요. `) +
            `기록·수정·삭제 요청은 propose_wealth_records 도구를 호출하세요. 준비되면 "준비됨"만 답하세요.`,
        },
      ],
    });
    turns.push({ role: "model", parts: [{ text: "준비됨" }] });

    for (const h of history) {
      const role = h.role === "model" || h.role === "assistant" ? "model" : "user";
      const content = String(h.content || "").trim().slice(0, 500);
      if (!content) continue;
      turns.push({ role, parts: [{ text: content }] });
    }
    turns.push({
      role: "user",
      parts: [
        {
          text:
            `${message}\n\n` +
            `(짧게 3~5문장. ${speakerName} 님께. 끝에 FOLLOWUPS: 블록 필수.)`,
        },
      ],
    });

    const apiKey = Deno.env.get("GEMINI_API_KEY");
    if (!apiKey) throw new Error("GEMINI_API_KEY missing");
    const model = resolveGeminiModel();

    let data: Record<string, unknown>;
    let usedSearch = false;
    let mcpToolsUsed: string[] = [];
    let proposedRecords: RecordDraft[] = [];
    if (light) {
      const res = await callGemini({
        apiKey,
        model,
        systemPrompt,
        turns,
        useSearch: false,
        useMcp,
        recordContext,
      });
      data = res.data;
      mcpToolsUsed = res.mcpToolsUsed;
      proposedRecords = res.proposedRecords;
    } else {
      usedSearch = true;
      try {
        const res = await callGemini({
          apiKey,
          model,
          systemPrompt,
          turns,
          useSearch: true,
          useMcp,
          recordContext,
        });
        data = res.data;
        mcpToolsUsed = res.mcpToolsUsed;
        proposedRecords = res.proposedRecords;
      } catch (e) {
        usedSearch = false;
        const res = await callGemini({
          apiKey,
          model,
          systemPrompt,
          turns,
          useSearch: false,
          useMcp: false,
          recordContext,
        });
        data = res.data;
        proposedRecords = res.proposedRecords;
        if (!data) throw e;
      }
    }

    const rawReply =
      (data?.candidates?.[0] &&
        ((data.candidates as Array<{ content?: { parts?: Array<{ text?: string }> } }>)[0]
          .content?.parts?.map((p) => p.text ?? "")
          .join("")
          ?.trim() ||
          "")) ||
      (proposedRecords.length
        ? `${speakerName} 님, 요청하신 기록 초안 ${proposedRecords.length}건을 준비했어요. 아래 카드를 확인하고 저장 버튼을 눌러주세요.`
        : "");
    if (!rawReply) throw new Error("Empty Gemini reply");

    const { reply, followups } = splitReplyAndFollowups(rawReply);
    const sources = light ? [] : extractGroundingSources(data);
    let finalReply = reply;
    if (!light && sources.length) {
      const lines = sources
        .slice(0, 3)
        .map((s, i) => `${i + 1}. ${s.title}`)
        .join("\n");
      if (!/근거|출처|검색/i.test(finalReply)) {
        finalReply = `${finalReply}\n\n참고 출처\n${lines}`;
      }
    }

    await supabase.from("ai_chat_logs").insert({
      user_id: user.id,
      user_query: message,
      ai_response: finalReply,
      context_summary: contextText.slice(0, 2000),
    });

    return json({
      ok: true,
      reply: finalReply,
      followups,
      sources,
      proposed_records: proposedRecords,
      speaker: speakerName,
      meta: {
        ...ctx.meta,
        model,
        context_chars: contextText.length,
        usage: data?.usageMetadata ?? null,
        light,
        grounded_search: usedSearch,
        mcp_enabled: useMcp,
        mcp_tools_used: mcpToolsUsed,
        proposed_records: proposedRecords.length,
        sources: sources.length,
        followups: followups.length,
        speaker: speakerName,
      },
    });
  } catch (e) {
    if (e instanceof Response) return e;
    return json(
      { ok: false, error: e instanceof Error ? e.message : "unknown" },
      500
    );
  }
});
