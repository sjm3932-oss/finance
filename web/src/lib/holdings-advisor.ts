import {
  aggregateByTicker,
  type AccountRow,
  type LiveHolding,
} from "@/lib/portfolio";
import { fmtCompactKrw, marketRegion } from "@/lib/money";

export type ExposureBucketKey =
  | "sp500"
  | "nasdaq"
  | "dividend"
  | "defensive"
  | "other_etf"
  | "single_stock";

export type ExposureBucketMeta = {
  key: ExposureBucketKey;
  label: string;
  shortLabel: string;
  color: string;
};

export const EXPOSURE_BUCKETS: ExposureBucketMeta[] = [
  { key: "sp500", label: "S&P500 지수", shortLabel: "S&P500", color: "var(--chart-invest)" },
  { key: "nasdaq", label: "나스닥·테크 ETF", shortLabel: "나스닥·테크", color: "var(--owner-mine)" },
  { key: "dividend", label: "배당·인컴 ETF", shortLabel: "배당", color: "var(--owner-spouse)" },
  { key: "defensive", label: "채권·금·방어", shortLabel: "방어·채권", color: "var(--chart-cash)" },
  { key: "other_etf", label: "기타 ETF", shortLabel: "기타ETF", color: "var(--chart-deposit)" },
  { key: "single_stock", label: "개별 주식", shortLabel: "개별주", color: "var(--up)" },
];

export type ClassifiedHolding = {
  ticker: string;
  name: string;
  valueKrw: number;
  pct: number;
  returnPct: number | null;
  region: string;
  ccy: string;
  bucket: ExposureBucketKey;
  isEtf: boolean;
  isBigTech: boolean;
  overlapGroup: string | null;
};

export type BucketBreakdown = ExposureBucketMeta & {
  valueKrw: number;
  pct: number;
  count: number;
  items: ClassifiedHolding[];
};

export type OverlapWarning = {
  groupKey: string;
  groupLabel: string;
  tickers: string[];
  names: string[];
  combinedPct: number;
  combinedValueKrw: number;
};

export type AdvisorInsight = {
  id: string;
  tone: "good" | "caution" | "warn" | "info";
  tag: string;
  title: string;
  detail: string;
};

export type HoldingsAdviceReport = {
  totalValueKrw: number;
  holdingCount: number;
  etfPct: number;
  singleStockPct: number;
  usExposurePct: number;
  krExposurePct: number;
  buckets: BucketBreakdown[];
  overlaps: OverlapWarning[];
  insights: AdvisorInsight[];
  topSingleStock: ClassifiedHolding | null;
};

const SP500_TICKERS = new Set([
  "VOO",
  "SPY",
  "IVV",
  "SPLG",
  "SPYM",
  "UPRO",
  "SSO",
  "RSP",
  "SPYG",
  "SPYV",
  "VFINX",
]);

const NASDAQ_TECH_TICKERS = new Set([
  "QQQ",
  "QQQM",
  "TQQQ",
  "QLD",
  "SOXX",
  "SMH",
  "SOXL",
  "XLK",
  "VGT",
  "FNGS",
  "MAGS",
  "ARKK",
  "IGV",
  "QTEC",
  "USD",
]);

const DIVIDEND_TICKERS = new Set([
  "SCHD",
  "JEPI",
  "JEPQ",
  "VYM",
  "VIG",
  "DGRO",
  "HDV",
  "SPYD",
  "DIVO",
  "VNQ",
  "O",
  "MAIN",
  "QYLD",
  "XYLD",
  "RYLD",
  "SPYI",
  "QQQI",
  "SVOL",
  "CONY",
  "TSLY",
  "NVDY",
  "MSTY",
  "SDY",
  "NOBL",
]);

const DEFENSIVE_TICKERS = new Set([
  "TLT",
  "IEF",
  "SHY",
  "SGOV",
  "BIL",
  "BND",
  "AGG",
  "BNDX",
  "TIP",
  "LQD",
  "HYG",
  "GLD",
  "IAU",
  "GLDM",
  "SLV",
  "TMF",
  "EDV",
  "VGLT",
  "VGSH",
  "USFR",
  "TFLO",
  "SHV",
]);

const OTHER_ETF_TICKERS = new Set([
  "VTI",
  "VT",
  "VXUS",
  "VEA",
  "VWO",
  "EWY",
  "EFA",
  "IWM",
  "DIA",
  "XLF",
  "XLE",
  "XLV",
  "XLI",
  "XLP",
  "XLU",
  "IBIT",
  "FBTC",
  "ETHA",
  "BITO",
  "KWEB",
  "EWJ",
  "INDA",
]);

const BIG_TECH_TICKERS = new Set([
  "AAPL",
  "MSFT",
  "NVDA",
  "AMZN",
  "GOOGL",
  "GOOG",
  "META",
  "TSLA",
  "AVGO",
  "NFLX",
  "AMD",
  "PLTR",
]);

const KR_ETF_BRAND_RE =
  /\b(KODEX|TIGER|ACE|RISE|KBSTAR|SOL|HANARO|PLUS|ARIRANG|KOSEF|TIMEFOLIO|WOORI|KIWOOM|1Q|ETF|ETN)\b/i;

function classifyTickerAndName(
  tickerRaw: string,
  nameRaw: string
): {
  bucket: ExposureBucketKey;
  isEtf: boolean;
  isBigTech: boolean;
  overlapGroup: string | null;
} {
  const tk = String(tickerRaw || "").trim().toUpperCase();
  const name = String(nameRaw || "").trim();
  const nameUpper = name.toUpperCase();

  // 1. S&P 500
  if (
    SP500_TICKERS.has(tk) ||
    /S&P\s*500|미국S&P/i.test(name)
  ) {
    return { bucket: "sp500", isEtf: true, isBigTech: false, overlapGroup: "sp500" };
  }

  // 2. Dividend / Income ETF (check before Nasdaq so "나스닥 커버드콜 / 배당" lands in dividend)
  if (
    DIVIDEND_TICKERS.has(tk) ||
    /(배당|다우존스|커버드콜|리츠|REIT|고배당|월배당|인컴|프리미엄)/i.test(name)
  ) {
    const isUsDivDow = tk === "SCHD" || /미국배당|다우존스/i.test(name);
    return {
      bucket: "dividend",
      isEtf: true,
      isBigTech: false,
      overlapGroup: isUsDivDow ? "us_div_dow" : null,
    };
  }

  // 3. Defensive (Bond / Gold / Cash-like ETF)
  if (
    DEFENSIVE_TICKERS.has(tk) ||
    /(국채|국고채|미국채|회사채|단기채|채권|CD금리|KOFR|머니마켓|파킹|금현물|골드|달러선물|TDF)/i.test(
      name
    )
  ) {
    return {
      bucket: "defensive",
      isEtf: true,
      isBigTech: false,
      overlapGroup: /미국채|TLT|TMF|EDV|IEF|VGLT/i.test(`${tk} ${name}`)
        ? "us_treasury"
        : null,
    };
  }

  // 4. Nasdaq / Tech ETF
  if (
    NASDAQ_TECH_TICKERS.has(tk) ||
    /(나스닥|NASDAQ|미국테크|빅테크|테크TOP|필라델피아|미국반도체|AI반도체)/i.test(
      name
    )
  ) {
    const isNasdaq100 =
      tk === "QQQ" || tk === "QQQM" || /나스닥\s*100|NASDAQ\s*100/i.test(name);
    return {
      bucket: "nasdaq",
      isEtf: true,
      isBigTech: false,
      overlapGroup: isNasdaq100 ? "nasdaq100" : null,
    };
  }

  // 5. Other ETFs
  if (
    OTHER_ETF_TICKERS.has(tk) ||
    KR_ETF_BRAND_RE.test(nameUpper) ||
    /(코스피\s*200|코스닥\s*150|니케이|인도니프티|항셍|2차전지|조선TOP|방산)/i.test(name)
  ) {
    const isKospi200 = /코스피\s*200|200TR|200\b/i.test(name) && /KODEX|TIGER|ACE|RISE|KBSTAR|PLUS|200/i.test(name);
    return {
      bucket: "other_etf",
      isEtf: true,
      isBigTech: false,
      overlapGroup: isKospi200 ? "kospi200" : null,
    };
  }

  // 6. Individual Stock
  const isBigTech =
    BIG_TECH_TICKERS.has(tk) ||
    /(애플|마이크로소프트|엔비디아|아마존|알파벳|구글|메타|테슬라|브로드컴)/.test(
      name
    );
  return {
    bucket: "single_stock",
    isEtf: false,
    isBigTech,
    overlapGroup: null,
  };
}

const OVERLAP_LABELS: Record<string, string> = {
  sp500: "S&P 500 지수",
  nasdaq100: "나스닥 100 지수",
  us_div_dow: "미국배당다우존스 (SCHD 계열)",
  us_treasury: "미국 국채",
  kospi200: "코스피 200",
};

function isTaxAdvantagedAccount(acc: AccountRow | undefined): boolean {
  if (!acc) return false;
  const hay = `${acc.institution || ""} ${acc.memo || ""}`;
  return /(연금|IRP|ISA|퇴직|DC|개인형)/i.test(hay);
}

export function analyzeHoldingsAdvice(
  live: LiveHolding[],
  accounts: AccountRow[]
): HoldingsAdviceReport {
  const agg = aggregateByTicker(live)
    .filter((r) => r.value_krw > 0)
    .sort((a, b) => b.value_krw - a.value_krw);

  const totalValueKrw = agg.reduce((s, r) => s + r.value_krw, 0);

  const classified: ClassifiedHolding[] = agg.map((r) => {
    const cls = classifyTickerAndName(r.ticker, r.name || r.ticker);
    return {
      ticker: r.ticker,
      name: r.name || r.ticker,
      valueKrw: r.value_krw,
      pct: totalValueKrw > 0 ? (r.value_krw / totalValueKrw) * 100 : 0,
      returnPct: r.return_pct,
      region: marketRegion(r.ticker, r.ccy),
      ccy: r.ccy,
      bucket: cls.bucket,
      isEtf: cls.isEtf,
      isBigTech: cls.isBigTech,
      overlapGroup: cls.overlapGroup,
    };
  });

  const buckets: BucketBreakdown[] = EXPOSURE_BUCKETS.map((meta) => {
    const items = classified.filter((c) => c.bucket === meta.key);
    const valueKrw = items.reduce((s, i) => s + i.valueKrw, 0);
    const pct = totalValueKrw > 0 ? (valueKrw / totalValueKrw) * 100 : 0;
    return {
      ...meta,
      valueKrw,
      pct,
      count: items.length,
      items,
    };
  });

  const bucketPct = (k: ExposureBucketKey) =>
    buckets.find((b) => b.key === k)?.pct ?? 0;

  const sp500Pct = bucketPct("sp500");
  const nasdaqPct = bucketPct("nasdaq");
  const dividendPct = bucketPct("dividend");
  const defensivePct = bucketPct("defensive");
  const singleStockPct = bucketPct("single_stock");
  const etfPct = totalValueKrw > 0 ? Math.max(0, 100 - singleStockPct) : 0;

  // US exposure includes USD-denominated holdings + KR-listed US ETFs (sp500, nasdaq, US dividend)
  const usExposureKrw = classified
    .filter(
      (c) =>
        c.ccy === "USD" ||
        c.bucket === "sp500" ||
        c.bucket === "nasdaq" ||
        /미국|US|S&P|나스닥|다우존스|SCHD/i.test(c.name)
    )
    .reduce((s, c) => s + c.valueKrw, 0);
  const usExposurePct =
    totalValueKrw > 0 ? (usExposureKrw / totalValueKrw) * 100 : 0;
  const krExposurePct =
    totalValueKrw > 0 ? Math.max(0, 100 - usExposurePct) : 0;

  // Hidden overlaps (2+ distinct tickers tracking the same underlying index)
  const overlapMap = new Map<string, ClassifiedHolding[]>();
  for (const c of classified) {
    if (!c.overlapGroup) continue;
    const list = overlapMap.get(c.overlapGroup) || [];
    list.push(c);
    overlapMap.set(c.overlapGroup, list);
  }
  const overlaps: OverlapWarning[] = [];
  for (const [groupKey, list] of overlapMap.entries()) {
    if (list.length < 2) continue;
    const combinedValueKrw = list.reduce((s, i) => s + i.valueKrw, 0);
    const combinedPct =
      totalValueKrw > 0 ? (combinedValueKrw / totalValueKrw) * 100 : 0;
    overlaps.push({
      groupKey,
      groupLabel: OVERLAP_LABELS[groupKey] || groupKey,
      tickers: list.map((i) => i.ticker),
      names: list.map((i) => i.name),
      combinedPct,
      combinedValueKrw,
    });
  }
  overlaps.sort((a, b) => b.combinedValueKrw - a.combinedValueKrw);

  const singleStocks = classified.filter((c) => !c.isEtf);
  const topSingleStock = singleStocks[0] || null;
  const bigTechSinglePct = singleStocks
    .filter((c) => c.isBigTech)
    .reduce((s, c) => s + c.pct, 0);

  // Build actionable insights (concise, contextual, non-alarmist)
  const insights: AdvisorInsight[] = [];

  if (totalValueKrw > 0) {
    // 1. Hidden overlap alert (different tickers, same index)
    if (overlaps.length > 0) {
      const topOv = overlaps[0];
      insights.push({
        id: `overlap-${topOv.groupKey}`,
        tone: topOv.combinedPct >= 50 ? "caution" : "info",
        tag: "숨은 중복",
        title: `${topOv.groupLabel}이 ${topOv.names.length}개 종목에 분산 (합산 ${topOv.combinedPct.toFixed(0)}%)`,
        detail: `${topOv.names.slice(0, 3).join(" · ")}${
          topOv.names.length > 3 ? ` 외 ${topOv.names.length - 3}개` : ""
        }는 이름은 달라도 같은 지수를 추종합니다.`,
      });
    }

    // 2. US Big-Tech / S&P500 tilt
    const combinedUsTechPct = sp500Pct + nasdaqPct + bigTechSinglePct;
    if (
      (sp500Pct >= 20 && nasdaqPct + bigTechSinglePct >= 25) ||
      nasdaqPct + bigTechSinglePct >= 45
    ) {
      const parts: string[] = [];
      if (sp500Pct >= 1) parts.push(`S&P500 ${sp500Pct.toFixed(0)}%`);
      if (nasdaqPct >= 1) parts.push(`나스닥·테크 ${nasdaqPct.toFixed(0)}%`);
      if (bigTechSinglePct >= 1) parts.push(`빅테크 개별주 ${bigTechSinglePct.toFixed(0)}%`);
      insights.push({
        id: "us-tech-overlap",
        tone: combinedUsTechPct >= 75 ? "caution" : "info",
        tag: "빅테크 중복",
        title: `미국 대형 기술주 연계 비중 ${combinedUsTechPct.toFixed(0)}%`,
        detail: `${parts.join(" + ")} 구성은 상위 기술주(M7)가 겹쳐 미국 기술주 조정 시 함께 흔들릴 수 있어요.`,
      });
    } else if (sp500Pct >= 50) {
      insights.push({
        id: "sp500-core",
        tone: "info",
        tag: "S&P500 중심",
        title: `S&P500 비중이 ${sp500Pct.toFixed(0)}%로 핵심 축입니다`,
        detail: `500개 미국 우량주에 분산돼 개별 기업 위험은 낮지만, 미국 증시·환율 흐름에 성과가 크게 연동됩니다.`,
      });
    }

    // 3. Single stock vs ETF risk distinction
    if (topSingleStock && topSingleStock.pct >= 20) {
      insights.push({
        id: `single-warn-${topSingleStock.ticker}`,
        tone: topSingleStock.pct >= 30 ? "warn" : "caution",
        tag: "개별주 집중",
        title: `개별주 '${topSingleStock.name}' 단일 비중 ${topSingleStock.pct.toFixed(0)}%`,
        detail: `지수 ETF와 달리 단일 기업 실적·이슈가 수익률에 바로 반영됩니다. 추가 매수 시 비중 상한을 정해 두면 안전해요.`,
      });
    } else if (singleStockPct === 0 && classified.length > 0) {
      insights.push({
        id: "etf-only",
        tone: "good",
        tag: "ETF 중심",
        title: `개별주 없이 ETF 100%로 기업 리스크 차단`,
        detail: `단일 기업 급락 위험 없이 지수·테마 단위로 깔끔하게 관리되고 있습니다.`,
      });
    }

    // 4. Defensive / income buffer check
    if (defensivePct < 1 && dividendPct < 10 && totalValueKrw >= 5_000_000) {
      insights.push({
        id: "no-defensive",
        tone: "info",
        tag: "공격형 구성",
        title: `채권·금·배당 등 하락장 완충 비중이 ${Math.round(defensivePct + dividendPct)}%`,
        detail: `부동산·예적금이 안전판이라면 의도된 성장형일 수 있지만, 주식 내 현금흐름이나 변동성 완화가 필요하면 배당·채권 비중을 점진적으로 검토해 보세요.`,
      });
    }

    // 5. Tax-advantaged account placement check (dividend / KR-listed US ETFs in taxable accounts)
    const accMap = new Map(accounts.map((a) => [a.id, a]));
    const hasTaxAdvAcc = accounts.some((a) => isTaxAdvantagedAccount(a));
    if (hasTaxAdvAcc) {
      let taxableDivOrKrUsKrw = 0;
      let totalDivOrKrUsKrw = 0;
      for (const h of live) {
        const val = Number(h.value_krw || 0);
        if (val <= 0) continue;
        const cls = classifyTickerAndName(h.ticker, h.name || h.ticker);
        const isTaxSensitive =
          cls.bucket === "dividend" ||
          (h.ccy === "KRW" && (cls.bucket === "sp500" || cls.bucket === "nasdaq"));
        if (!isTaxSensitive) continue;
        totalDivOrKrUsKrw += val;
        if (!isTaxAdvantagedAccount(accMap.get(h.account_id))) {
          taxableDivOrKrUsKrw += val;
        }
      }
      if (
        totalDivOrKrUsKrw >= 3_000_000 &&
        taxableDivOrKrUsKrw / totalDivOrKrUsKrw >= 0.65
      ) {
        insights.push({
          id: "tax-placement",
          tone: "info",
          tag: "절세 배치",
          title: `배당·국내상장 미국ETF의 ${Math.round(
            (taxableDivOrKrUsKrw / totalDivOrKrUsKrw) * 100
          )}%가 일반 계좌에 있어요`,
          detail: `향후 신규 매수분은 ISA·연금저축·IRP 계좌에 우선 담으면 배당소득세·과세이연 면에서 유리합니다.`,
        });
      }
    }
  }

  return {
    totalValueKrw,
    holdingCount: classified.length,
    etfPct,
    singleStockPct,
    usExposurePct,
    krExposurePct,
    buckets,
    overlaps,
    insights: insights.slice(0, 4),
    topSingleStock,
  };
}

/** Build a concise, structured prompt for on-demand AI holdings review via wealth-chat. */
export function buildAiHoldingsReviewPrompt(
  report: HoldingsAdviceReport,
  scopeLabel: string
): string {
  const activeBuckets = report.buckets
    .filter((b) => b.pct >= 1)
    .map((b) => `${b.shortLabel} ${b.pct.toFixed(0)}%`)
    .join(", ");
  const overlapText = report.overlaps.length
    ? report.overlaps
        .map(
          (o) =>
            `${o.groupLabel}(${o.names.join("+")} 합산 ${o.combinedPct.toFixed(0)}%)`
        )
        .join("; ")
    : "특이 동일지수 중복 없음";

  return `[보유 종목 구조 리뷰 요청 - 범위: ${scopeLabel}]
현재 보유 ${report.holdingCount}종목(총 ${fmtCompactKrw(report.totalValueKrw)}원) 기준 자동 분류 결과입니다:
- 성격별 비중: ${activeBuckets || "없음"}
- ETF ${report.etfPct.toFixed(0)}% / 개별주 ${report.singleStockPct.toFixed(0)}% · 미국 연계 ${report.usExposurePct.toFixed(0)}%
- 숨은 동일지수 중복: ${overlapText}

매수·매도 단정 권유 없이, 위 보유 종목 구성만 보고 아래 3가지를 짧고 실용적으로 조언해 주세요:
1) 잘 구성된 점 1가지
2) 주의할 쏠림·숨은 중복 1가지 (S&P500/빅테크/개별주 관점)
3) 다음에 여윳돈이 생기면 신규 적립 시 검토해볼 보완 방향 1가지`;
}
