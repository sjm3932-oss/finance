import { OcrUploadForm } from "@/components/OcrUploadForm";
import { PageIntro } from "@/components/ui";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function OcrPage() {
  const supabase = await createClient();
  const { data: accounts } = await supabase
    .from("accounts")
    .select("id,institution,currency,memo,ownership")
    .order("institution");

  return (
    <div className="space-y-4">
      <PageIntro
        subtitle="인식된 내역은 승인 후 장부에 반영됩니다."
        action={{ label: "검토·승인 함", href: "/ocr/review", tone: "subtle" }}
      />
      <OcrUploadForm accounts={accounts || []} />
    </div>
  );
}
