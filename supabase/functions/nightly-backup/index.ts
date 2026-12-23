// Nightly logical backup: dump public tables to Storage bucket `backups`, keep 7 days
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {
  corsHeaders,
  json,
  requireCronOrCoupleUser,
  serviceClient,
} from "../_shared/gemini.ts";

// NEVER include secret tables (app_settings, kis_api_settings) in logical backups.
const EXCLUDED_SECRET_TABLES = new Set(["app_settings", "kis_api_settings"]);

const TABLES = [
  "users",
  "accounts",
  "holdings",
  "market_prices",
  "trades",
  "cash_flows",
  "debts",
  "daily_snapshots",
  "market_index_snapshots",
  "tax_records",
  "ai_chat_logs",
  "ocr_staging",
  "push_subscriptions",
  "allowed_emails",
  "holding_daily_snapshots",
  "dividends",
  "debt_transactions",
  "debt_rate_history",
  "other_assets",
  "deposits",
  "allocation_targets",
  "calendar_schedules",
  "wealth_alert_events",
];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  try {
    await requireCronOrCoupleUser(req);
    const supabase = serviceClient();

    // Auto-prune ai_chat_logs older than 10 days before nightly backup
    const chatCutoffIso = new Date(
      Date.now() - 10 * 24 * 60 * 60 * 1000
    ).toISOString();
    const { count: prunedChatLogs } = await supabase
      .from("ai_chat_logs")
      .delete({ count: "exact" })
      .lt("created_at", chatCutoffIso);

    const dump: Record<string, unknown> = {
      exported_at: new Date().toISOString(),
      tables: {},
    };

    for (const table of TABLES) {
      if (EXCLUDED_SECRET_TABLES.has(table)) continue;
      const allRows: unknown[] = [];
      let pageErr: string | null = null;
      const pageSize = 1000;
      for (let from = 0; from < 50_000; from += pageSize) {
        const { data, error } = await supabase
          .from(table)
          .select("*")
          .range(from, from + pageSize - 1);
        if (error) {
          pageErr = error.message;
          break;
        }
        const batch = data ?? [];
        allRows.push(...batch);
        if (batch.length < pageSize) break;
      }
      if (pageErr) {
        (dump.tables as Record<string, unknown>)[table] = { error: pageErr };
      } else {
        (dump.tables as Record<string, unknown>)[table] = allRows;
      }
    }

    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const path = `logical/${stamp}.json`;
    const body = JSON.stringify(dump);
    const { error: upErr } = await supabase.storage
      .from("backups")
      .upload(path, new Blob([body], { type: "application/json" }), {
        contentType: "application/json",
        upsert: true,
      });
    if (upErr) throw upErr;

    // Retention: delete files older than 7 days
    const { data: files } = await supabase.storage.from("backups").list("logical", {
      limit: 100,
    });
    const cutoff = Date.now() - 7 * 24 * 3600 * 1000;
    const removed: string[] = [];
    for (const f of files ?? []) {
      const updated = f.updated_at ? Date.parse(f.updated_at) : 0;
      if (updated && updated < cutoff) {
        const full = `logical/${f.name}`;
        await supabase.storage.from("backups").remove([full]);
        removed.push(full);
      }
    }

    return json({
      ok: true,
      path,
      bytes: body.length,
      removed,
      pruned_chat_logs: prunedChatLogs ?? 0,
    });
  } catch (e) {
    if (e instanceof Response) return e;
    return json({ ok: false, error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
