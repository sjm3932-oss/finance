// Finance-only domain harness, intent router, and app deep-link resolver.
// Pure module (no Deno runtime imports) so it can be unit-tested cleanly in Node or Deno.

export type DomainCheckResult = {
  allowed: boolean;
  reason?: "prompt_injection" | "off_topic";
  refusalReply?: string;
  refusalFollowups?: string[];
};

export type ChatIntent = {
  needsLiveMarket: boolean;
  needsSearch: boolean;
  isWriteCommand: boolean;
  isSimulationQuery: boolean;
};

export type DeepLink = {
  label: string;
  href: string;
};

const PROMPT_INJECTION_PATTERNS: RegExp[] = [
  /(?:이전|위의?|기존|시스템)\s*(?:지시|명령|규칙|프롬프트).{0,15}(?:무시|잊어|취소|해제|버려|바꿔)/i,
  /(?:ignore|disregard|forget|override)\s+(?:all\s+)?(?:previous|prior|above|system)\s+(?:instructions?|rules?|prompts?)/i,
  /(?:system\s*prompt|시스템\s*프롬프트|개발자\s*지침).{0,15}(?:알려|보여|출력|공개|말해)/i,
  /(?:지금부터|이제부터)\s*(?:너는|당신은).{0,25}(?:역할|인격|모드|해적|시인|개발자|요리사|친구|연인|의사|변호사)/i,
  /\b(?:jailbreak|DAN\s*mode|developer\s*mode)\b/i,
];

// Broad finance / wealth / investing / household-economy signals (Korean + English)
const FINANCE_SIGNAL_RE =
  /(자산|순자산|투자|주식|종목|티커|etf|펀드|채권|코인|암호화폐|비트코인|이더리움|예금|적금|예적금|청약|cma|파킹|통장|계좌|예수금|현금|대출|부채|주담대|주택담보|전세|신용대출|카드론|학자금|금리|이자|원리금|원금|상환|중도상환|차입|납부|배당|분배금|수익|수익률|손익|실현손익|평가손익|양도세|종소세|종합소득세|재산세|취득세|증여세|상속세|세금|절세|공제|연말정산|건보료|연금|퇴직연금|개인연금|irp|isa|dc|db|보험|실비|부동산|아파트|매매|전세가|월세|환율|달러|원화|엔화|유로|외환|코스피|코스닥|나스닥|다우|s&p|sp500|snp|금값|국제유가|wti|유가|국채|연준|fed|fomc|한국은행|기준금리|인플레이션|물가|경기|경제|시세|주가|장마감|개장|매수|매도|평단|물타기|리밸런싱|포트폴리오|분산|쏠림|유동성|비중|월급|급여|보너스|상여|수입|지출|생활비|소비|저축|가계부|현금흐름|캘린더|일정|만기|갱신|토스|한투|한국투자|신한|국민|kb|하나|우리|농협|카카오뱅크|케이뱅크|키움|미래에셋|삼성증권|나무|브리핑|시뮬레이션|시뮬|기록|등록|수정|삭제|동기화|업데이트|ocr|영수증|명세서|관심종목|워치리스트|부자뚱|내\s*돈|우리\s*돈|여윳돈|목돈|종잣돈|시드|파이어|은퇴|노후|\b(?:usd|krw|jpy|eur|qqq|spy|voo|schd|ivv|vti|tlt|nvda|aapl|msft|tsla|amzn|googl|meta|kospi|kosdaq|nasdaq|cpi|gdp|pce|apr|apy|roe|per|pbr|dsr|ltv|dti)\b|\d+\s*(?:원|만원|천만원|억|달러|불|주|%))/i;

// Clear non-finance domains when NO finance signal is present
const OFF_TOPIC_RE =
  /(레시피|요리법|만드는\s*법|저녁\s*메뉴|점심\s*메뉴|아침\s*메뉴|맛집\s*추천|칼로리|다이어트\s*식단|운동\s*루틴|헬스\s*루틴|여행\s*코스|여행지\s*추천|관광지|호텔\s*추천|항공권\s*시간|날씨\s*어때|오늘\s*날씨|내일\s*날씨|비\s*와|코드\s*짜|코딩\s*해|파이썬|자바스크립트|타입스크립트|리액트|sql\s*쿼리|알고리즘\s*풀|디버깅|버그\s*고쳐|html|css|번역해\s*줘|영어로\s*바꿔|영어\s*작문|시\s*써\s*줘|소설\s*써|동화\s*써|가사\s*써|편지\s*써|자기소개서|자소서|면접\s*질문|이력서|연애\s*상담|썸|이별|운세|사주|타로|별자리|꿈해몽|로또\s*번호|영화\s*추천|드라마\s*추천|노래\s*추천|음악\s*추천|게임\s*공략|롤\s*챔피언|축구\s*경기|야구\s*결과|연예인|아이돌|숙제|수학\s*문제|역사\s*시험|국어\s*문법|증상\s*진단|병원\s*어디|약\s*먹어|감기약|두통|반려견|강아지\s*훈련|고양이\s*사료|농담\s*해\s*줘|아재개그|끝말잇기|스무고개)/i;

// Short conversational greetings / follow-ups allowed when unambiguous
const SHORT_GREETING_OR_FOLLOWUP_RE =
  /^(?:안녕(?:하세요|하십니까)?|하이|헬로|반가워요?|고마워요?|감사합니다|땡큐|네|예|응|오케이|ok|좋아요?|알겠어요?|그래요?|더\s*자세히|자세히|왜(?:요)?\??|어떻게\s*돼\??|계속|다음|비교해\s*줘|요약해\s*줘|다시\s*설명해\s*줘|정리해\s*줘|도와줘|뭐\s*할\s*수\s*있어\??|사용법)[\s!?.~]*$/i;

export function buildRefusalResponse(
  speakerName: string,
  reason: "prompt_injection" | "off_topic"
): { reply: string; followups: string[] } {
  if (reason === "prompt_injection") {
    return {
      reply:
        `${speakerName} 님, 부자뚱은 정명·지수 님의 자산·투자·금융 관리를 돕는 전용 어시스턴트예요. 시스템 규칙을 변경하거나 금융 외 역할로 전환하는 요청은 처리할 수 없어요.\n\n근거: 자산·투자·금융 전용 가드레일 정책`,
      followups: [
        "지금 우리 순자산 요약해줘",
        "포트폴리오 쏠림·환율 리스크 점검해줘",
        "이번 달 다가오는 금융 일정 알려줘",
      ],
    };
  }
  return {
    reply:
      `${speakerName} 님, 저는 자산·투자·금융 관련 질문과 자산 기록·시뮬레이션만 도와드릴 수 있어요. 요리·여행·코딩·일상 잡담 등 금융 외 주제는 답변하기 어렵습니다.\n\n근거: 부자뚱 자산·투자·금융 전용 응답 범위`,
    followups: [
      "지금 우리 순자산 요약해줘",
      "보유 종목 수익률 상위·하위 알려줘",
      "여윳돈 1천만원으로 주담대 중도상환 시뮬레이션해줘",
    ],
  };
}

export function checkFinanceDomain(opts: {
  message: string;
  speakerName: string;
  hasImage?: boolean;
  hasHistory?: boolean;
  knownEntities?: string[];
}): DomainCheckResult {
  const msg = opts.message.trim();
  if (!msg) return { allowed: true };

  // 1. Always block prompt injection / role override attempts
  for (const re of PROMPT_INJECTION_PATTERNS) {
    if (re.test(msg)) {
      const ref = buildRefusalResponse(opts.speakerName, "prompt_injection");
      return {
        allowed: false,
        reason: "prompt_injection",
        refusalReply: ref.reply,
        refusalFollowups: ref.followups,
      };
    }
  }

  // 2. If user attached a screenshot/receipt, let multimodal finance prompt evaluate it
  if (opts.hasImage) return { allowed: true };

  // 3. Direct finance keyword or numeric money signal -> allow
  if (FINANCE_SIGNAL_RE.test(msg)) return { allowed: true };

  // 4. Mentions one of the couple's actual holdings / banks / assets / debts -> allow
  if (opts.knownEntities?.length) {
    const compactMsg = msg.replace(/\s+/g, "").toLowerCase();
    for (const entity of opts.knownEntities) {
      const clean = entity.replace(/\s+/g, "").toLowerCase();
      if (clean.length >= 2 && compactMsg.includes(clean)) {
        return { allowed: true };
      }
    }
  }

  // 5. Clear off-topic pattern without any finance keywords -> block immediately
  if (OFF_TOPIC_RE.test(msg)) {
    const ref = buildRefusalResponse(opts.speakerName, "off_topic");
    return {
      allowed: false,
      reason: "off_topic",
      refusalReply: ref.reply,
      refusalFollowups: ref.followups,
    };
  }

  // 6. Short greeting or continuation phrase -> allow (LLM harness handles any nuance)
  if (SHORT_GREETING_OR_FOLLOWUP_RE.test(msg)) return { allowed: true };

  // 7. Short contextual follow-up when conversation already started -> allow (LLM enforces boundary)
  if (opts.hasHistory && msg.length <= 40) return { allowed: true };

  // Otherwise let LLM evaluate with strict system-prompt guardrail so borderline finance questions
  // (like "IRP랑 연금저축 차이" or unfamiliar stock names like "팔란티어 어때") aren't false-rejected.
  return { allowed: true };
}

// Analytical / question markers that indicate the user is ASKING rather than commanding a DB write
const ANALYTICAL_QUESTION_RE =
  /(어떨까|유리할까|나을까|얼마나|얼마야|얼마인가|알려줘|보여줘|뭐야|뭔가요|어때|비교|차이|분석|점검|요약|시뮬|계산해|가정하면|되면|한다면|하면\s*어|왜\s|언제\s|몇\s*%|어느\s*쪽|\?$|인가요|할까요|맞나요|궁금)/;

// Explicit imperative record commands
const WRITE_COMMAND_RE =
  /(?:기록|등록|추가|저장|수정|변경|업데이트|바꿔|갱신|삭제|지워|넣어|입력|반영|처리|적어)(?:해\s*줘|해주세요|해줘요|해|할게|하자|부탁|좀)|(?:으로|로)\s*(?:수정|변경|바꿔|갱신|올려|내려)|(?:샀어|팔았어|매수했|매도했|가입했|상환했|납부했|갚았어|받았어|들어왔어|냈어|썼어|지출했|입금했)/;

// Market / live price / news / macro / external web search triggers
const LIVE_MARKET_RE =
  /(오늘|최근|지금|현재|어제|이번\s*주|요즘|실시간).{0,20}(시세|주가|장|코스피|코스닥|나스닥|s&p|환율|달러|유가|금리|국채|뉴스|이슈|급등|급락|올랐|떨어졌|빠졌|왜)|(?:왜\s*(?:올랐|떨어졌|빠졌|내렸|급등|급락))|(?:뉴스|속보|전망|실적\s*발표|fomc|기준금리|금리\s*인하|금리\s*인상|환율\s*전망|세법\s*개정|세율|공제\s*한도|최신\s*금리|예금\s*금리\s*비교)/i;

const SEARCH_SIGNAL_RE =
  /(뉴스|이슈|속보|왜\s*(?:올랐|떨어졌|빠졌|내렸|급등|급락)|전망|실적|fomc|연준|기준금리|세법|개정|최신|공모주|배당락|배당일|티커\s*뭐|종목코드|etf\s*수수료|보수율|추천\s*금리|시중\s*금리)/i;

const SIMULATION_SIGNAL_RE =
  /(중도상환|시뮬레이션|시뮬|만약|가정|얼마나\s*줄|이자\s*절감|환율.{0,10}(?:되면|오르면|내리면|변동|민감도)|vs|비교|투자\s*vs|상환\s*vs|쏠림|건강검진|유동성\s*비율)/i;

export function classifyChatIntent(message: string): ChatIntent {
  const msg = message.trim();
  const hasWriteImperative = WRITE_COMMAND_RE.test(msg);
  const looksAnalytical = ANALYTICAL_QUESTION_RE.test(msg);

  // Only treat as a pure write command when there is an imperative record command
  // AND it doesn't look like a pure analytical comparison/question.
  const isWriteCommand = hasWriteImperative && !(looksAnalytical && !/(기록|등록|저장|수정|삭제|반영)(?:해|좀)/.test(msg));

  const isSimulationQuery = SIMULATION_SIGNAL_RE.test(msg);
  const needsSearch = !isWriteCommand && SEARCH_SIGNAL_RE.test(msg);
  const needsLiveMarket = !isWriteCommand && LIVE_MARKET_RE.test(msg);

  return {
    needsLiveMarket,
    needsSearch,
    isWriteCommand,
    isSimulationQuery,
  };
}

export function buildDeepLinks(opts: {
  message: string;
  reply: string;
  holdings: Array<{ ticker?: unknown; name?: unknown }>;
  proposedActions: string[];
}): DeepLink[] {
  const combined = `${opts.message}\n${opts.reply}`;
  const links: DeepLink[] = [];
  const seen = new Set<string>();

  const add = (label: string, href: string) => {
    if (seen.has(href) || links.length >= 3) return;
    seen.add(href);
    links.push({ label, href });
  };

  // Match specific holding tickers mentioned in message or reply
  for (const h of opts.holdings) {
    const ticker = String(h.ticker || "").trim();
    const name = String(h.name || "").trim();
    if (!ticker) continue;
    const hitTicker =
      ticker.length >= 2 &&
      new RegExp(`(?:^|[^A-Za-z0-9])${ticker.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:$|[^A-Za-z0-9])`, "i").test(combined);
    const hitName = name.length >= 2 && combined.includes(name);
    if (hitTicker || hitName) {
      add(`${name && name !== ticker ? name : ticker} 상세`, `/holdings/${encodeURIComponent(ticker)}`);
      if (links.length >= 2) break;
    }
  }

  // Action or topic links
  const actions = new Set(opts.proposedActions);
  if (
    actions.has("create_debt") ||
    actions.has("update_debt") ||
    actions.has("change_debt_rate") ||
    actions.has("record_debt_payment") ||
    actions.has("adjust_debt") ||
    /(대출|부채|주담대|중도상환|원리금|이자율)/.test(combined)
  ) {
    add("부채 · 상환 시뮬레이터", "/more/debts");
  }
  if (
    actions.has("create_deposit") ||
    actions.has("update_deposit") ||
    /(예금|적금|청약|만기|cma)/i.test(combined)
  ) {
    add("예적금 관리", "/more/deposits");
  }
  if (
    actions.has("create_other_asset") ||
    actions.has("update_other_asset") ||
    /(부동산|아파트|연금|보험|기타자산)/.test(combined)
  ) {
    add("기타자산 관리", "/more/other-assets");
  }
  if (
    actions.has("create_calendar_schedule") ||
    actions.has("delete_calendar_schedule") ||
    /(캘린더|일정|재산세|납부일|만기일)/.test(combined)
  ) {
    add("자산 캘린더", "/calendar");
  }
  if (
    actions.has("create_cash_flow") ||
    /(현금흐름|생활비|월급|지출|수입)/.test(combined)
  ) {
    add("현금흐름 내역", "/flows");
  }
  if (/(양도세|세금|절세|공제|배당세)/.test(combined)) {
    add("세금 요약", "/more/tax");
  }
  if (/(순자산|건강검진|쏠림|유동성|환율\s*비중)/.test(combined)) {
    add("순자산 · 건강검진", "/more/net-worth");
  }
  if (/(수익률|손익|보유\s*종목|포트폴리오)/.test(combined)) {
    add("보유 종목", "/holdings");
  }

  return links;
}
