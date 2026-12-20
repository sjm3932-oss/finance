// Shared helpers for Edge Functions
import { createClient, type SupabaseClient, type User } from "jsr:@supabase/supabase-js@2";

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

export function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function anonKey(): string {
  const key = Deno.env.get("SUPABASE_ANON_KEY");
  if (!key) throw new Error("SUPABASE_ANON_KEY missing");
  return key;
}

export function userClient(req: Request): SupabaseClient {
  const auth = req.headers.get("Authorization") ?? "";
  return createClient(Deno.env.get("SUPABASE_URL")!, anonKey(), {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false },
  });
}

export function serviceClient(): SupabaseClient {
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  );
}

export async function requireUser(req: Request) {
  const supabase = userClient(req);
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) {
    throw json({ ok: false, error: "unauthorized" }, 401);
  }
  return { supabase, user };
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  if (!a || !b) return false;
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
}

/** JWT + DB allow-list (allowed_emails). Blocks non-couple callers before service-role reads. */
export async function requireCoupleUser(req: Request): Promise<{
  supabase: SupabaseClient;
  user: User;
}> {
  const { supabase, user } = await requireUser(req);
  const email = (user.email || "").trim().toLowerCase();
  if (!email) {
    throw json({ ok: false, error: "forbidden: no email" }, 403);
  }

  const admin = serviceClient();
  const { data: allowed, error } = await admin.rpc("email_is_allowed", {
    p_email: email,
  });
  if (error) {
    // Fallback: direct table read via service role (RPC missing / older DB)
    const { data: rows } = await admin
      .from("allowed_emails")
      .select("email");
    const matched = (rows ?? []).some(
      (r: { email?: string | null }) =>
        String(r.email || "").trim().toLowerCase() === email
    );
    if (!matched) {
      throw json({ ok: false, error: "forbidden" }, 403);
    }
  } else if (!allowed) {
    throw json({ ok: false, error: "forbidden" }, 403);
  }

  return { supabase, user };
}

/** Allow pg_cron (service_role / CRON_SECRET / app_settings sb_secret) or an authenticated couple member. */
export async function requireCronOrCoupleUser(req: Request): Promise<
  | { mode: "cron" }
  | { mode: "user"; supabase: SupabaseClient; user: User }
> {
  const authHeader = (req.headers.get("Authorization") ?? "").trim();
  const bearer = authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice(7).trim()
    : "";
  const cronHeader = (req.headers.get("x-cron-secret") ?? "").trim();

  const cronSecret = (Deno.env.get("CRON_SECRET") ?? "").trim();
  const serviceKey = (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "").trim();

  if (cronSecret && (timingSafeEqualStr(cronHeader, cronSecret) || timingSafeEqualStr(bearer, cronSecret))) {
    return { mode: "cron" };
  }
  if (serviceKey && timingSafeEqualStr(bearer, serviceKey)) {
    return { mode: "cron" };
  }
  // Support Supabase new secret API key (sb_secret_...) stored in app_settings for pg_cron
  if (bearer.startsWith("sb_secret_")) {
    const admin = serviceClient();
    const { data: row } = await admin
      .from("app_settings")
      .select("value")
      .eq("key", "service_role_key")
      .maybeSingle();
    const dbKey = String(row?.value ?? "").trim();
    if (dbKey && timingSafeEqualStr(bearer, dbKey)) {
      return { mode: "cron" };
    }
  }

  const { supabase, user } = await requireCoupleUser(req);
  return { mode: "user", supabase, user };
}

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
export const FALLBACK_GEMINI_MODEL = "gemini-2.5-flash-lite";

export function resolveGeminiModel(): string {
  return (Deno.env.get("GEMINI_MODEL") || "").trim() || DEFAULT_GEMINI_MODEL;
}

export function minimalThinkingConfig(
  model: string
): Record<string, unknown> | undefined {
  const m = model.toLowerCase();
  if (m.includes("gemini-2.5-pro")) {
    return { thinkingBudget: 128 };
  }
  if (m.includes("gemini-2.5")) {
    return { thinkingBudget: 0 };
  }
  if (
    m.includes("gemini-3.5") ||
    m.includes("gemini-3.6") ||
    m.includes("gemini-3.1-flash-lite") ||
    m.includes("gemini-3-flash")
  ) {
    return { thinkingLevel: "MINIMAL" };
  }
  if (m.includes("gemini-3") || m.includes("gemini-4")) {
    return { thinkingLevel: "LOW" };
  }
  return undefined;
}

export async function geminiGenerate(opts: {
  parts: unknown[];
  temperature?: number;
  maxOutputTokens?: number;
  systemInstruction?: string;
}) {
  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) throw new Error("GEMINI_API_KEY missing in function secrets");
  const primaryModel = resolveGeminiModel();

  async function runModel(model: string) {
    const url =
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
    const thinkingConfig = minimalThinkingConfig(model);
    const generationConfig: Record<string, unknown> = {
      temperature: opts.temperature ?? 0.3,
      maxOutputTokens: opts.maxOutputTokens ?? 2048,
    };
    if (thinkingConfig) {
      generationConfig.thinkingConfig = thinkingConfig;
    }
    const body: Record<string, unknown> = {
      contents: [{ role: "user", parts: opts.parts }],
      generationConfig,
    };
    if (opts.systemInstruction) {
      body.systemInstruction = { parts: [{ text: opts.systemInstruction }] };
    }

    return fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify(body),
    });
  }

  let res = await runModel(primaryModel);
  if (res.status === 404 && primaryModel !== FALLBACK_GEMINI_MODEL) {
    res = await runModel(FALLBACK_GEMINI_MODEL);
  }
  if (!res.ok) {
    const t = await res.text();
    throw new Error(`Gemini ${res.status}: ${t.slice(0, 400)}`);
  }
  const data = await res.json();
  const text =
    data?.candidates?.[0]?.content?.parts
      ?.map((p: { text?: string }) => p.text ?? "")
      .join("") ?? "";
  if (!text) throw new Error("Empty Gemini response");
  return text.trim();
}

export function extractJsonObject(text: string): Record<string, unknown> {
  let t = text.trim();
  if (t.startsWith("```")) {
    t = t.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  }
  try {
    const data = JSON.parse(t);
    if (data && typeof data === "object" && !Array.isArray(data)) return data;
  } catch {
    /* fall through */
  }
  const match = t.match(/\{[\s\S]*\}/);
  if (!match) throw new Error("Gemini response did not contain JSON");
  const data = JSON.parse(match[0]);
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("Gemini JSON root must be an object");
  }
  return data;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}
