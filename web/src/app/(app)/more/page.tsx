import Link from "next/link";
import { LogoutButton } from "@/components/AuthButtons";

type MenuLink = {
  title: string;
  body: string;
  href: string;
  badge?: string;
};

const SECTIONS: { heading: string; items: MenuLink[] }[] = [
  {
    heading: "데이터 연동 · 기록",
    items: [
      {
        title: "기록하기",
        body: "계좌 · 예적금 · 부동산·기타 · 매매 · 배당 · 부채",
        href: "/record",
      },
      {
        title: "토스 · 한투 동기화",
        body: "증권사 보유 종목과 예수금을 자동으로 반영",
        href: "/record?tab=toss",
        badge: "자동",
      },
      {
        title: "스크린샷 OCR",
        body: "증권·대출 화면 캡처를 AI로 인식 후 승인",
        href: "/ocr",
        badge: "AI",
      },
    ],
  },
  {
    heading: "분석 · 세금",
    items: [
      {
        title: "손익 분석",
        body: "미실현 · 실현 손익 · 배당 · 월별 추이",
        href: "/pnl",
      },
      {
        title: "세금 계산",
        body: "해외주식 양도차익 입력 · 예상 양도세",
        href: "/more/tax",
      },
      {
        title: "자산 챗 AI",
        body: "내 자산 질문과 말로 바로 기록하기",
        href: "/chat",
      },
    ],
  },
  {
    heading: "자산 상세",
    items: [
      {
        title: "순자산 구성",
        body: "트리맵 · 현금 · 예적금 · 기타 · 부채 통합",
        href: "/more/net-worth",
      },
      {
        title: "예적금",
        body: "원금 · 이율 · 만기 · 적금 자동 누적",
        href: "/more/deposits",
      },
      {
        title: "기타자산",
        body: "부동산 · 연금 · 보험 · 매수가 대비 수익률",
        href: "/more/other-assets",
      },
      {
        title: "부채",
        body: "잔금 · 상환 진행률 · 금리 변동 · 상환 이력",
        href: "/more/debts",
      },
    ],
  },
];

export default function MorePage() {
  return (
    <div className="space-y-5">
      {SECTIONS.map((sec) => (
        <section key={sec.heading} className="space-y-2">
          <h2 className="px-1 text-xs font-extrabold tracking-wide text-muted">
            {sec.heading}
          </h2>
          <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-soft">
            {sec.items.map((item) => (
              <Link
                key={item.href + item.title}
                href={item.href}
                prefetch
                className="flex items-center justify-between gap-3 border-b border-line px-4 py-3.5 last:border-b-0 touch-manipulation transition-colors active:bg-canvas"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[15px] font-extrabold tracking-tight text-ink">
                      {item.title}
                    </span>
                    {item.badge ? (
                      <span className="rounded-md bg-brand-soft px-1.5 py-0.5 text-[10px] font-extrabold text-brand-dark">
                        {item.badge}
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-0.5 truncate text-xs text-muted">
                    {item.body}
                  </div>
                </div>
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  aria-hidden
                  className="shrink-0 text-muted"
                >
                  <path
                    d="M9 6l6 6-6 6"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </Link>
            ))}
          </div>
        </section>
      ))}

      <section className="space-y-2">
        <h2 className="px-1 text-xs font-extrabold tracking-wide text-muted">
          계정
        </h2>
        <div className="flex items-center justify-between rounded-2xl border border-line bg-surface px-4 py-3.5 shadow-soft">
          <div>
            <div className="text-sm font-extrabold text-ink">세션 관리</div>
            <div className="text-xs text-muted">
              현재 기기에서 부자뚱 로그아웃
            </div>
          </div>
          <LogoutButton />
        </div>
      </section>
    </div>
  );
}
