import { createClient, getCurrentUser } from "@/lib/supabase/server";
import { ChatClient } from "@/components/ChatClient";
import { displayNameFromUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function ChatPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const [sp, user, supabase] = await Promise.all([
    searchParams,
    getCurrentUser(),
    createClient(),
  ]);
  const speakerName = displayNameFromUser(user || {});

  const { data: logs } = await supabase
    .from("ai_chat_logs")
    .select("user_query,ai_response,created_at")
    .neq("user_query", "morning_briefing")
    .order("created_at", { ascending: false })
    .limit(12);

  const initialTurns = (logs || [])
    .reverse()
    .flatMap((l) => {
      const turns: { role: "user" | "model"; content: string }[] = [];
      if (l.user_query) turns.push({ role: "user", content: l.user_query });
      if (l.ai_response) turns.push({ role: "model", content: l.ai_response });
      return turns;
    });

  return (
    <div className="flex min-h-[calc(100dvh-3.5rem)] flex-col space-y-3">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight">자산 챗</h1>
        <p className="mt-1 text-sm text-muted">
          {speakerName} 님 · 자산 질문 · 말로 바로 기록
        </p>
      </div>
      <ChatClient
        initialTurns={initialTurns}
        speakerName={speakerName}
        initialQuery={sp.q || ""}
      />
    </div>
  );
}
