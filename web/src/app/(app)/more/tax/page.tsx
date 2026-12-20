import { loadTaxYear } from "@/lib/data-insights";
import { TaxForms } from "@/components/TaxForms";
import { PageIntro } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function TaxPage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string }>;
}) {
  const sp = await searchParams;
  const yearNum = Number(sp.year);
  const year = Number.isFinite(yearNum) && yearNum >= 2020 ? yearNum : undefined;
  const { year: y, row } = await loadTaxYear(year);

  return (
    <div className="space-y-4">
      <PageIntro
        breadcrumb={{ label: "더보기", href: "/more", current: "세금" }}
        subtitle={`${y}년 해외주식 양도세 기록 · 추정`}
      />
      <TaxForms year={y} row={row} />
    </div>
  );
}
