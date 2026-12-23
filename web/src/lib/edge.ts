"use client";

import { createClient } from "@/lib/supabase/client";

async function getEdgeAuth(): Promise<{ base: string; token: string; anonKey: string }> {
  const supabase = createClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  if (userError || !user) {
    throw new Error("로그인이 필요합니다.");
  }

  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session?.access_token) {
    throw new Error("로그인이 필요합니다.");
  }

  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!base) throw new Error("NEXT_PUBLIC_SUPABASE_URL missing");

  return {
    base,
    token: session.access_token,
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "",
  };
}

export async function invokeEdge<T = Record<string, unknown>>(
  name: string,
  body: Record<string, unknown>
): Promise<T> {
  const { base, token, anonKey } = await getEdgeAuth();

  const res = await fetch(`${base}/functions/v1/${name}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      apikey: anonKey,
    },
    body: JSON.stringify(body),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.ok === false) {
    const ip =
      typeof data?.egress_ip === "string" && data.egress_ip
        ? ` IP ${data.egress_ip}`
        : "";
    const msg = data?.error || `Edge ${name} failed (${res.status})`;
    throw new Error(msg.includes(data?.egress_ip) ? msg : `${msg}${ip}`);
  }
  return data as T;
}

export async function invokeEdgeStream<T = Record<string, unknown>>(
  name: string,
  body: Record<string, unknown>,
  handlers: {
    signal?: AbortSignal;
    onStatus?: (status: { step?: string; message?: string }) => void;
    onDelta?: (text: string) => void;
  }
): Promise<T> {
  const { base, token, anonKey } = await getEdgeAuth();

  const res = await fetch(`${base}/functions/v1/${name}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "text/event-stream, application/json",
      Authorization: `Bearer ${token}`,
      apikey: anonKey,
    },
    body: JSON.stringify({ ...body, stream: true }),
    signal: handlers.signal,
  });

  const ct = (res.headers.get("content-type") || "").toLowerCase();
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data?.error || `Edge ${name} failed (${res.status})`);
  }

  // Fallback if Edge Function responded with plain JSON
  if (!ct.includes("text/event-stream") || !res.body) {
    const data = await res.json().catch(() => ({}));
    if (data?.ok === false) {
      throw new Error(data?.error || `Edge ${name} failed`);
    }
    return data as T;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let finalPayload: T | null = null;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const frames = buf.split(/\r?\n\r?\n/);
    buf = frames.pop() ?? "";

    for (const frame of frames) {
      if (!frame.trim()) continue;
      let eventName = "message";
      const dataLines: string[] = [];
      for (const line of frame.split(/\r?\n/)) {
        if (line.startsWith("event:")) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          dataLines.push(line.slice(5).trim());
        }
      }
      if (!dataLines.length) continue;
      const raw = dataLines.join("\n");
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(raw) as Record<string, unknown>;
      } catch {
        continue;
      }

      if (eventName === "status") {
        handlers.onStatus?.({
          step: typeof parsed.step === "string" ? parsed.step : undefined,
          message: typeof parsed.message === "string" ? parsed.message : undefined,
        });
      } else if (eventName === "delta") {
        if (typeof parsed.text === "string" && parsed.text) {
          handlers.onDelta?.(parsed.text);
        }
      } else if (eventName === "done") {
        finalPayload = parsed as T;
      } else if (eventName === "error") {
        throw new Error(
          typeof parsed.error === "string" ? parsed.error : "응답 생성 중 오류가 발생했습니다."
        );
      }
    }
  }

  if (!finalPayload) {
    throw new Error("스트리밍 응답이 완료되지 않았습니다.");
  }
  return finalPayload;
}
