import { createClient } from "@/lib/supabase/server";
import { OcrReviewPanel } from "@/components/OcrReviewPanel";
import { PageIntro } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function OcrReviewPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string }>;
}) {
  const sp = await searchParams;
  const supabase = await createClient();
  const { data: rows } = await supabase
    .from("ocr_staging")
    .select("id,status,image_url,parsed_json,created_at")
    .in("status", ["pending", "failed"])
    .order("created_at", { ascending: false })
    .limit(20);

  const items = [];
  for (const r of rows || []) {
    let signed: string | null = null;
    if (r.image_url) {
      const { data } = await supabase.storage
        .from("ocr-screenshots")
        .createSignedUrl(r.image_url, 3600);
      signed = data?.signedUrl || null;
    }
    items.push({ ...r, signed_url: signed });
  }

  return (
    <div className="space-y-4">
      <PageIntro
        breadcrumb={{ label: "OCR", href: "/ocr", current: "검토·승인" }}
        subtitle="대기·실패 항목만 표시 · 승인 시 DB 트리거가 자동 반영"
      />
      <OcrReviewPanel items={items} focusId={sp.id} />
    </div>
  );
}
