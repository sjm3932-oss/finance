import Link from "next/link";
import type { ComponentType } from "react";
import { LogoutButton } from "@/components/AuthButtons";
import {
  Badge,
  Card,
  IconBank,
  IconBuilding,
  IconCalendar,
  IconCamera,
  IconChat,
  IconChevronRight,
  IconDebt,
  IconEdit,
  IconPie,
  IconPnl,
  IconSync,
  type IconProps,
} from "@/components/ui";

type MenuLink = {
  title: string;
  body: string;
  href: string;
  badge?: string;
  icon: ComponentType<IconProps>;
  iconTone: string;
};

const SECTIONS: { heading: string; items: MenuLink[] }[] = [
  {
    heading: "데이터 연동 · 기록",
    items: [
      {
        title: "기록하기",
        body: "계좌 · 예적금 · 부동산·기타 · 매매 · 배당 · 이자 · 부채",
        href: "/record",
        icon: IconEdit,
        iconTone: "bg-brand-soft text-brand-dark",
      },
      {
        title: "토스 · 한투 동기화",
        body: "증권사 보유 종목과 예수금을 자동으로 반영",
        href: "/record?tab=toss",
        badge: "자동",
        icon: IconSync,
        iconTone: "bg-down-soft text-down",
      },
      {
        title: "스크린샷 OCR",
        body: "증권·대출 화면 캡처를 AI로 인식 후 승인",
        href: "/ocr",
        badge: "AI",
        icon: IconCamera,
        iconTone: "bg-owner-mine-soft text-owner-mine",
      },
    ],
  },
  {
    heading: "분석 · AI",
    items: [
      {
        title: "손익 분석",
        body: "미실현 · 실현 손익 · 배당 · 월별 추이",
        href: "/pnl",
        icon: IconPnl,
        iconTone: "bg-up-soft text-up",
      },
      {
        title: "자산 챗 AI",
        body: "내 자산 질문과 말로 바로 기록하기",
        href: "/chat",
        icon: IconChat,
        iconTone: "bg-brand-soft text-brand-dark",
      },
    ],
  },
  {
    heading: "자산 상세",
    items: [
      {
        title: "자산 캘린더",
        body: "대출·적금 납입 · 만기 D-Day · 예상 배당",
        href: "/calendar",
        icon: IconCalendar,
        iconTone: "bg-warn-soft text-warn",
      },
      {
        title: "순자산 구성",
        body: "건강검진 · 현금 · 예적금 · 기타 · 부채 통합",
        href: "/more/net-worth",
        icon: IconPie,
        iconTone: "bg-brand-soft text-brand-dark",
      },
      {
        title: "예적금",
        body: "원금 · 이율 · 만기 · 적금 자동 누적",
        href: "/more/deposits",
        icon: IconBank,
        iconTone: "bg-down-soft text-down",
      },
      {
        title: "기타자산",
        body: "부동산 · 연금 · 보험 · 매수가 대비 수익률",
        href: "/more/other-assets",
        icon: IconBuilding,
        iconTone: "bg-owner-spouse-soft text-owner-spouse",
      },
      {
        title: "부채",
        body: "잔금 · 상환 진행률 · 금리 변동 · 상환 이력",
        href: "/more/debts",
        icon: IconDebt,
        iconTone: "bg-up-soft text-up",
      },
    ],
  },
];

export default function MorePage() {
  return (
    <div className="space-y-4">
      {SECTIONS.map((sec) => (
        <section key={sec.heading} className="space-y-2">
          <h2 className="px-1 text-xs font-extrabold tracking-wide text-muted">
            {sec.heading}
          </h2>
          <Card padding="none" overflow>
            {sec.items.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href + item.title}
                  href={item.href}
                  prefetch
                  className="flex items-center justify-between gap-3 border-b border-line px-4 py-3.5 last:border-b-0 press-row"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${item.iconTone}`}
                    >
                      <Icon size={18} />
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[15px] font-extrabold tracking-tight text-ink">
                          {item.title}
                        </span>
                        {item.badge ? (
                          <Badge tone="brand">{item.badge}</Badge>
                        ) : null}
                      </div>
                      <div className="mt-0.5 truncate text-xs text-muted">
                        {item.body}
                      </div>
                    </div>
                  </div>
                  <IconChevronRight size={16} className="shrink-0 text-muted" />
                </Link>
              );
            })}
          </Card>
        </section>
      ))}

      <section className="space-y-2">
        <h2 className="px-1 text-xs font-extrabold tracking-wide text-muted">
          계정
        </h2>
        <Card className="flex items-center justify-between">
          <div>
            <div className="text-sm font-extrabold text-ink">세션 관리</div>
            <div className="text-xs text-muted">
              현재 기기에서 부자뚱 로그아웃
            </div>
          </div>
          <LogoutButton />
        </Card>
      </section>
    </div>
  );
}
