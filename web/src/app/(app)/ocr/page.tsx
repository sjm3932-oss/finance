import Link from "next/link";
import { OcrUploadForm } from "@/components/OcrUploadForm";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function OcrPage() {
  const supabase = await createClient();
  const { data: accounts } = await supabase
    .from("accounts")
    .select("id,institution")
    .order("institution");

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted">
          인식된 내역은 승인 후 장부에 반영됩니다.
        </p>
        <Link
          href="/ocr/review"
          prefetch
          className="shrink-0 rounded-xl bg-surface px-3 py-1.5 text-xs font-bold text-brand ring-1 ring-line"
        >
          검토·승인 함 ›
        </Link>
      </div>
      <OcrUploadForm accounts={accounts || []} />
    </div>
  );
}
