"use client";

import { useMemo, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  OWNERSHIP_KO,
  institutionsForOwnership,
  subsForInstitution,
  type AccountRow,
  type DepositRow,
} from "@/lib/portfolio";
import { IconChevronDown } from "@/components/ui/Icons";
import { filterChipClass } from "@/components/ui/Primitives";

const OWNER_OPTS = [
  { value: "전체", label: "전체", dot: null },
  { value: "mine", label: OWNERSHIP_KO.mine, dot: "var(--owner-mine)" },
  { value: "spouse", label: OWNERSHIP_KO.spouse, dot: "var(--owner-spouse)" },
] as const;

export type FilterValue = {
  own: string;
  inst: string;
  sub: string;
};

export function PortfolioFilters({
  accounts,
  deposits,
  value,
  onChange,
}: {
  accounts: Array<
    Pick<AccountRow, "id" | "institution" | "ownership" | "memo" | "currency">
  >;
  deposits?: Array<Pick<DepositRow, "institution" | "ownership">>;
  /** Optional controlled state for instant client-side filtering (0ms). */
  value?: FilterValue;
  onChange?: (next: FilterValue) => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const [openInst, setOpenInst] = useState(false);

  const own = value ? value.own || "전체" : params.get("own") || "전체";
  const inst = value ? value.inst || "전체" : params.get("inst") || "전체";
  const sub = value ? value.sub || "전체" : params.get("sub") || "전체";

  const childInstitutions = useMemo(
    () =>
      institutionsForOwnership(accounts, own === "전체" ? null : own, deposits),
    [accounts, deposits, own]
  );
  const childSubs = useMemo(() => {
    if (!inst || inst === "전체") return [];
    return subsForInstitution(
      accounts as AccountRow[],
      inst,
      own === "전체" ? null : own
    );
  }, [accounts, inst, own]);

  function applyFilter(nextOwn: string, nextInst: string, nextSub: string) {
    const cleanOwn = nextOwn || "전체";
    const cleanInst = nextInst || "전체";
    const cleanSub =
      !nextSub || nextSub === "전체" || cleanInst === "전체" ? "전체" : nextSub;

    if (onChange) {
      onChange({ own: cleanOwn, inst: cleanInst, sub: cleanSub });
      if (typeof window !== "undefined") {
        const next = new URLSearchParams(window.location.search);
        if (cleanOwn === "전체") next.delete("own");
        else next.set("own", cleanOwn);
        if (cleanInst === "전체") next.delete("inst");
        else next.set("inst", cleanInst);
        if (cleanSub === "전체") next.delete("sub");
        else next.set("sub", cleanSub);
        const q = next.toString();
        window.history.replaceState(null, "", q ? `${pathname}?${q}` : pathname);
      }
      return;
    }

    const next = new URLSearchParams(params.toString());
    if (cleanOwn === "전체") next.delete("own");
    else next.set("own", cleanOwn);
    if (cleanInst === "전체") next.delete("inst");
    else next.set("inst", cleanInst);
    if (cleanSub === "전체") next.delete("sub");
    else next.set("sub", cleanSub);
    const q = next.toString();
    start(() => {
      router.push(q ? `${pathname}?${q}` : pathname);
    });
  }

  function selectOwn(nextOwn: string) {
    const children = institutionsForOwnership(
      accounts,
      nextOwn === "전체" ? null : nextOwn,
      deposits
    );
    const nextInst =
      inst !== "전체" && children.includes(inst) ? inst : "전체";
    const nextSubs =
      nextInst !== "전체"
        ? subsForInstitution(
            accounts as AccountRow[],
            nextInst,
            nextOwn === "전체" ? null : nextOwn
          )
        : [];
    const nextSub =
      sub !== "전체" && nextSubs.some((s) => s.key === sub) ? sub : "전체";
    applyFilter(nextOwn, nextInst, nextSub);
  }

  function selectInst(name: string) {
    const nextSubs =
      name !== "전체"
        ? subsForInstitution(
            accounts as AccountRow[],
            name,
            own === "전체" ? null : own
          )
        : [];
    const nextSub =
      sub !== "전체" && nextSubs.some((s) => s.key === sub) ? sub : "전체";
    applyFilter(own, name, nextSub);
    if (nextSubs.length <= 1) setOpenInst(false);
  }

  const instOpts = ["전체", ...childInstitutions];
  const showSubs = inst !== "전체" && childSubs.length > 1;
  const activeSubLabel =
    sub !== "전체" ? childSubs.find((s) => s.key === sub)?.label || sub : null;
  const instSummary =
    inst === "전체"
      ? "금융기관"
      : activeSubLabel
        ? `${inst} · ${activeSubLabel}`
        : inst;
  const hasAnyFilter = own !== "전체" || inst !== "전체";

  return (
    <div className={`space-y-2 ${pending ? "opacity-70" : ""}`}>
      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
        <div
          className="inline-flex shrink-0 items-center rounded-xl bg-surface p-1 ring-1 ring-line"
          role="group"
          aria-label="소유 필터"
        >
          {OWNER_OPTS.map((o) => {
            const active = own === o.value;
            return (
              <button
                key={o.value}
                type="button"
                disabled={pending}
                aria-pressed={active}
                onClick={() => selectOwn(o.value)}
                className={`inline-flex min-h-8 items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold transition disabled:cursor-wait ${
                  active
                    ? "bg-brand text-white shadow-sm"
                    : "text-muted hover:text-ink"
                }`}
              >
                {o.dot ? (
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ background: active ? "#ffffff" : o.dot }}
                    aria-hidden
                  />
                ) : null}
                <span>{o.label}</span>
              </button>
            );
          })}
        </div>

        {childInstitutions.length > 0 ? (
          <button
            type="button"
            disabled={pending}
            aria-expanded={openInst}
            onClick={() => setOpenInst((v) => !v)}
            className={`inline-flex min-h-10 shrink-0 items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold transition press-card ${
              inst !== "전체"
                ? "bg-ink text-surface shadow-sm"
                : "bg-surface text-muted ring-1 ring-line hover:text-ink"
            }`}
          >
            <span className="max-w-[9rem] truncate">{instSummary}</span>
            <IconChevronDown
              size={14}
              className={`shrink-0 transition-transform ${openInst ? "rotate-180" : ""}`}
            />
          </button>
        ) : null}

        {hasAnyFilter ? (
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              setOpenInst(false);
              applyFilter("전체", "전체", "전체");
            }}
            className="inline-flex min-h-10 shrink-0 items-center rounded-xl px-2.5 py-1.5 text-xs font-bold text-muted hover:text-ink"
          >
            초기화
          </button>
        ) : null}
      </div>

      {pending ? (
        <p className="text-[11px] font-semibold text-brand">필터 적용 중…</p>
      ) : null}

      {openInst && childInstitutions.length > 0 ? (
        <div className="space-y-2.5 rounded-2xl border border-line bg-surface p-3 shadow-soft">
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <p className="text-[11px] font-bold text-muted">금융기관 선택</p>
              <button
                type="button"
                onClick={() => setOpenInst(false)}
                className="text-[11px] font-bold text-brand"
              >
                닫기
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {instOpts.map((name) => {
                const active = inst === name;
                return (
                  <button
                    key={name}
                    type="button"
                    disabled={pending}
                    aria-pressed={active}
                    onClick={() => selectInst(name)}
                    className={`min-h-8 rounded-full px-3 py-1 text-xs font-bold transition press-card ${filterChipClass(
                      active,
                      "ink"
                    )}`}
                  >
                    {name}
                  </button>
                );
              })}
            </div>
          </div>

          {showSubs ? (
            <div className="border-t border-line pt-2.5">
              <p className="mb-1.5 text-[11px] font-bold text-muted">
                {inst} · 세부 계좌
              </p>
              <div className="flex flex-wrap gap-1.5">
                {[{ key: "전체", label: "전체" }, ...childSubs].map((s) => {
                  const active = sub === s.key;
                  return (
                    <button
                      key={s.key}
                      type="button"
                      disabled={pending}
                      aria-pressed={active}
                      onClick={() => {
                        applyFilter(own, inst, s.key);
                        setOpenInst(false);
                      }}
                      className={`min-h-8 rounded-full px-3 py-1 text-xs font-bold transition press-card ${filterChipClass(
                        active,
                        "brand"
                      )}`}
                    >
                      {s.label}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {inst !== "전체" ? (
        <p className="text-[11px] text-muted">
          {sub !== "전체"
            ? "세부 계좌 필터 중에는 부동산·기타자산과 예적금·미연결 부채가 제외됩니다."
            : "금융기관 필터 중에는 부동산·기타자산과 타 기관·미연결 부채가 제외됩니다."}
        </p>
      ) : null}
    </div>
  );
}
