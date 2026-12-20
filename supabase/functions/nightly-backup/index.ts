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
  "watchlist",
];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  try {
    await requireCronOrCoupleUser(req);
    const supabase = serviceClient();

    const dump: Record<string, unknown> = {
      exported_at: new Date().toISOString(),
      tables: {},
    };

    for (const table of TABLES) {
      if (EXCLUDED_SECRET_TABLES.has(table)) continue;
      const { data, error } = await supabase.from(table).select("*");
      if (error) {
        (dump.tables as Record<string, unknown>)[table] = { error: error.message };
      } else {
        (dump.tables as Record<string, unknown>)[table] = data;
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
    });
  } catch (e) {
    if (e instanceof Response) return e;
    return json({ ok: false, error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
