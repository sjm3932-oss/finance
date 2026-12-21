// Morning briefing: snapshot context → Gemini → Web Push to all subscriptions
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import webpush from "npm:web-push@3.6.7";
import {
  corsHeaders,
  FALLBACK_GEMINI_MODEL,
  json,
  minimalThinkingConfig,
  requireCronOrCoupleUser,
  resolveGeminiModel,
  serviceClient,
} from "../_shared/gemini.ts";

async function geminiBrief(prompt: string, apiKey: string) {
  const primaryModel = resolveGeminiModel();

  async function runModel(model: string) {
    const url =
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
    const thinkingConfig = minimalThinkingConfig(model);
    const generationConfig: Record<string, unknown> = {
      temperature: 0.4,
      maxOutputTokens: 512,
    };
    if (thinkingConfig) {
      generationConfig.thinkingConfig = thinkingConfig;
    }
    return fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig,
      }),
    });
  }

  let res = await runModel(primaryModel);
  if (res.status === 404 && primaryModel !== FALLBACK_GEMINI_MODEL) {
    res = await runModel(FALLBACK_GEMINI_MODEL);
  }
  if (!res.ok) {
    const t = await res.text();
    throw new Error(`Gemini ${res.status}: ${t}`);
  }
  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "")
    .join("") ?? "";
  if (!text) throw new Error("Empty Gemini briefing");
  return text.trim();
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  try {
    await requireCronOrCoupleUser(req);
    const supabase = serviceClient();
    const geminiKey = Deno.env.get("GEMINI_API_KEY");
    if (!geminiKey) throw new Error("GEMINI_API_KEY missing in function secrets");

    // Ensure today's snapshot exists
    await supabase.rpc("compute_daily_snapshot");

    const { data: snap } = await supabase
      .from("daily_snapshots")
      .select("*")
      .order("snapshot_date", { ascending: false })
      .limit(1)
      .maybeSingle();

    const [{ data: holdings }, { data: accounts }, { data: prices }] =
      await Promise.all([
        supabase
          .from("holdings")
          .select("account_id,ticker,name,quantity,avg_price,currency"),
        supabase
          .from("accounts")
          .select("id,account_type,currency"),
        supabase
          .from("market_prices")
          .select("ticker,price,currency,updated_at"),
      ]);

    const priceMap = new Map(
      (prices ?? []).map((p: Record<string, unknown>) => [String(p.ticker), p]),
    );
    const acctMap = new Map(
      (accounts ?? []).map((a: Record<string, unknown>) => [String(a.id), a]),
    );
    const fx = priceMap.get("USDKRW") as
      | { price?: number; updated_at?: string }
      | undefined;
    const usdkrw = fx?.price != null ? Number(fx.price) : null;

    const compactPortfolio = (holdings ?? [])
      .map((h: Record<string, unknown>) => {
        const acct = acctMap.get(String(h.account_id)) as
          | { account_type?: string; currency?: string }
          | undefined;
        if (acct?.account_type === "loan") return null;
        const ticker = String(h.ticker ?? "");
        const mp = priceMap.get(ticker) as
          | { price?: number; currency?: string }
          | undefined;
        const qty = Number(h.quantity ?? 0);
        const avg = Number(h.avg_price ?? 0);
        const px = mp?.price != null ? Number(mp.price) : avg > 0 ? avg : null;
        const ccy = String(
          h.currency ?? mp?.currency ?? acct?.currency ?? "KRW",
        ).toUpperCase();
        const mv = px != null ? px * qty : 0;
        const valKrw =
          ccy === "USD" ? (usdkrw != null ? mv * usdkrw : 0) : mv;
        const retPct =
          px != null && avg > 0
            ? Math.round(((px - avg) / avg) * 1000) / 10
            : null;
        return {
          name: h.name ?? ticker,
          val_krw: Math.round(valKrw),
          ret_pct: retPct,
        };
      })
      .filter((p): p is { name: unknown; val_krw: number; ret_pct: number | null } => p !== null)
      .sort((a, b) => b.val_krw - a.val_krw)
      .slice(0, 15);

    const prompt = `당신은 부부 공동자산 비서입니다. 아래 JSON을 바탕으로 한국어로 아침 브리핑을 작성하세요.
3~6문장, 핵심만. 순자산/투자자산/부채, 두드러진 종목 등락, 오늘 체크할 액션 1개를 포함하세요.
데이터:
snapshot=${JSON.stringify(snap)}
usdkrw=${JSON.stringify(fx?.price ?? null)}
portfolio=${JSON.stringify(compactPortfolio)}`;

    const briefing = await geminiBrief(prompt, geminiKey);

    await supabase.from("ai_chat_logs").insert({
      user_query: "morning_briefing",
      ai_response: briefing,
      context_summary: JSON.stringify({ snap, fx }),
    });

    const vapidPublic = Deno.env.get("VAPID_PUBLIC_KEY");
    const vapidPrivate = Deno.env.get("VAPID_PRIVATE_KEY");
    const vapidSubject = Deno.env.get("VAPID_SUBJECT") ?? "mailto:sjm3932@gmail.com";

    let pushSent = 0;
    let pushErrors: string[] = [];
    if (vapidPublic && vapidPrivate) {
      webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);
      const { data: subs } = await supabase.from("push_subscriptions").select("*");
      const payload = JSON.stringify({
        title: "부자뚱",
        body: briefing.slice(0, 180),
        url: Deno.env.get("PUBLIC_APP_URL") ?? "/",
      });
      for (const sub of subs ?? []) {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh_key, auth: sub.auth_key },
            },
            payload,
          );
          pushSent++;
        } catch (e) {
          pushErrors.push(String(e));
          // Drop gone subscriptions
          if (String(e).includes("410") || String(e).includes("404")) {
            await supabase.from("push_subscriptions").delete().eq("id", sub.id);
          }
        }
      }
    }

    return json({
      ok: true,
      briefing,
      pushSent,
      pushErrors: pushErrors.slice(0, 5),
    });
  } catch (e) {
    if (e instanceof Response) return e;
    return json({ ok: false, error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
