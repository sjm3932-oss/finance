import { createClient, getCurrentUser } from "@/lib/supabase/server";
import { ChatClient, type ChatPageContext, type ChatTurn, type SmartReminder } from "@/components/ChatClient";
import { coupleNameFromEmail, displayNameFromUser } from "@/lib/auth";
import { todayKst } from "@/lib/dates";
import type { AiRecordDraft } from "@/lib/record";

export const dynamic = "force-dynamic";

function pageLabelFromPath(from: string, ticker?: string): string | null {
  if (!from) return null;
  if (ticker) return `종목 상세 (${ticker})`;
  if (from.startsWith("/holdings")) return "보유 종목";
  if (from.startsWith("/more/debts")) return "부채 · 상환 시뮬레이터";
  if (from.startsWith("/more/deposits")) return "예적금";
  if (from.startsWith("/more/other-assets")) return "기타자산";
  if (from.startsWith("/more/net-worth")) return "순자산 · 건강검진";
  if (from.startsWith("/more/tax")) return "세금";
  if (from.startsWith("/calendar")) return "자산 캘린더";
  if (from.startsWith("/flows")) return "현금흐름";
  if (from.startsWith("/pnl")) return "손익";
  return null;
}

type RawChatLog = {
  user_id?: string | null;
  user_query?: string | null;
  ai_response?: string | null;
  created_at?: string | null;
  session_id?: string | null;
  meta?: Record<string, unknown> | null;
};

export default async function ChatPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; from?: string; ticker?: string }>;
}) {
  const [sp, user, supabase] = await Promise.all([
    searchParams,
    getCurrentUser(),
    createClient(),
  ]);
  const speakerName = displayNameFromUser(user || {});
  const today = todayKst();
  const monthStart = `${today.slice(0, 7)}-01`;

  // Fetch logs (with graceful fallback if 0039 migration hasn't run yet), users, and reminder inputs in parallel
  const [logsAttempt, usersRes, otherAssetsRes, debtsRes, monthDebtTxRes] =
    await Promise.all([
      supabase
        .from("ai_chat_logs")
        .select("user_id,user_query,ai_response,created_at,session_id,meta")
        .neq("user_query", "morning_briefing")
        .order("created_at", { ascending: false })
        .limit(14),
      supabase.from("users").select("id,display_name,email"),
      supabase
        .from("other_assets")
        .select("name,asset_kind,updated_at")
        .neq("asset_kind", "deposit")
        .order("updated_at", { ascending: true })
        .limit(4),
      supabase
        .from("debts")
        .select("id,lender,principal,monthly_payment")
        .gt("principal", 0)
        .limit(6),
      supabase
        .from("debt_transactions")
        .select("debt_id")
        .gte("tx_date", monthStart),
    ]);

  let logRows: RawChatLog[] = (logsAttempt.data || []) as RawChatLog[];
  if (logsAttempt.error) {
    const fallback = await supabase
      .from("ai_chat_logs")
      .select("user_id,user_query,ai_response,created_at")
      .neq("user_query", "morning_briefing")
      .order("created_at", { ascending: false })
      .limit(14);
    logRows = (fallback.data || []) as RawChatLog[];
  }

  // Filter out legacy internal holdings review prompts
  logRows = logRows.filter(
    (l) => !String(l.user_query || "").startsWith("[보유 종목 구조 리뷰 요청")
  );

  // Build user_id -> speaker display name map
  const userNameMap = new Map<string, string>();
  for (const u of usersRes.data || []) {
    const rec = u as { id?: string; display_name?: string | null; email?: string | null };
    if (!rec.id) continue;
    const resolved =
      coupleNameFromEmail(rec.email) ||
      (rec.display_name || "").trim() ||
      "회원";
    userNameMap.set(rec.id, resolved);
  }
  if (user?.id) {
    userNameMap.set(user.id, speakerName);
  }

  // If latest log has a session_id, group by that session; otherwise take recent 10 rows
  const latestSessionId = logRows[0]?.session_id || null;
  const scopedLogs = latestSessionId
    ? logRows.filter((l) => l.session_id === latestSessionId)
    : logRows.slice(0, 10);

  const initialTurns: ChatTurn[] = scopedLogs
    .slice()
    .reverse()
    .flatMap((l) => {
      const turns: ChatTurn[] = [];
      const rowSpeaker =
        (l.user_id && userNameMap.get(l.user_id)) || speakerName;
      if (l.user_query) {
        turns.push({
          role: "user",
          content: l.user_query,
          speakerName: rowSpeaker,
        });
      }
      if (l.ai_response) {
        const meta = (l.meta || {}) as Record<string, unknown>;
        turns.push({
          role: "model",
          content: l.ai_response,
          sources: Array.isArray(meta.sources)
            ? (meta.sources as Array<{ title: string; uri: string }>)
            : undefined,
          followups: Array.isArray(meta.followups)
            ? (meta.followups as string[])
            : undefined,
          deepLinks: Array.isArray(meta.deep_links)
            ? (meta.deep_links as Array<{ label: string; href: string }>)
            : undefined,
          proposedRecords: Array.isArray(meta.proposed_records)
            ? (meta.proposed_records as AiRecordDraft[])
            : undefined,
          offTopic: meta.off_topic === true,
        });
      }
      return turns;
    });

  // Smart check-in reminders (max 2)
  const reminders: SmartReminder[] = [];
  const paidDebtIds = new Set(
    (monthDebtTxRes.data || []).map((t) => String((t as { debt_id?: string }).debt_id || ""))
  );
  for (const d of debtsRes.data || []) {
    const rec = d as {
      id?: string;
      lender?: string | null;
      monthly_payment?: number | null;
    };
    if (!rec.id || !rec.lender || paidDebtIds.has(rec.id)) continue;
    if (Number(rec.monthly_payment || 0) > 0) {
      reminders.push({
        id: `debt-${rec.id}`,
        tag: "이번 달 납부",
        label: `${rec.lender} 이번 달 원리금 납부 기록하기`,
        prompt: `${rec.lender} 이번 달 원리금 ${Math.round(Number(rec.monthly_payment)).toLocaleString("ko-KR")}원 납부 기록해줘`,
      });
      break;
    }
  }

  const nowMs = Date.now();
  for (const o of otherAssetsRes.data || []) {
    const rec = o as { name?: string | null; updated_at?: string | null };
    if (!rec.name || !rec.updated_at) continue;
    const days = Math.floor((nowMs - new Date(rec.updated_at).getTime()) / 86_400_000);
    if (days >= 60) {
      reminders.push({
        id: `asset-${rec.name}`,
        tag: `${days}일 경과`,
        label: `${rec.name} 시세 최신화하기`,
        prompt: `${rec.name} 현재 등록된 시세 확인하고 업데이트하고 싶어`,
      });
      break;
    }
  }

  const fromPath = (sp.from || "").trim();
  const ticker = (sp.ticker || "").trim();
  const label = pageLabelFromPath(fromPath, ticker);
  const pageContext: ChatPageContext | null = fromPath
    ? { path: fromPath, label: label || fromPath, ...(ticker ? { ticker } : {}) }
    : null;

  return (
    <div className="flex min-h-[calc(100dvh-3.5rem)] flex-col space-y-2.5">
      <ChatClient
        initialTurns={initialTurns}
        initialSessionId={latestSessionId || undefined}
        speakerName={speakerName}
        initialQuery={sp.q || ""}
        pageContext={pageContext}
        reminders={reminders}
      />
    </div>
  );
}
