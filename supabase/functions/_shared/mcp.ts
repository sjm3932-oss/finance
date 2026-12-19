// Streamable HTTP MCP client helper for Supabase Edge Functions.
export type McpConfig = {
  url: string;
  token: string;
};

export function getMcpConfig(): McpConfig | null {
  const url = (Deno.env.get("BROKER_MCP_URL") || "").trim();
  if (!url) return null;
  const token = (Deno.env.get("BROKER_MCP_TOKEN") || "").trim();
  return { url, token };
}

function mcpHeaders(token: string, sessionId?: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    Host: "localhost:8765", // Bypass FastMCP host check
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (sessionId) headers["Mcp-Session-Id"] = sessionId;
  return headers;
}

function parseRpcPayload(raw: string, contentType: string): Record<string, unknown> {
  if (contentType.includes("text/event-stream")) {
    const lines = raw.split(/\r?\n/);
    let lastData: Record<string, unknown> | null = null;
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const chunk = line.slice(5).trim();
      if (!chunk || chunk === "[DONE]") continue;
      try {
        const parsed = JSON.parse(chunk);
        if (parsed && typeof parsed === "object") {
          lastData = parsed as Record<string, unknown>;
        }
      } catch {
        // ignore partial SSE comment/heartbeat frames
      }
    }
    if (lastData) return lastData;
    throw new Error("MCP SSE response did not contain JSON-RPC data");
  }
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object") {
    throw new Error("Invalid MCP JSON-RPC response");
  }
  return parsed as Record<string, unknown>;
}

async function postRpc(
  cfg: McpConfig,
  body: Record<string, unknown>,
  {
    sessionId,
    timeoutMs,
  }: { sessionId?: string | null; timeoutMs: number },
): Promise<{ payload: Record<string, unknown>; sessionId: string | null }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(cfg.url, {
      method: "POST",
      headers: mcpHeaders(cfg.token, sessionId),
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    const nextSession = res.headers.get("mcp-session-id") || sessionId || null;
    const raw = await res.text();
    if (!res.ok) {
      throw new Error(`MCP HTTP ${res.status}: ${raw.slice(0, 300)}`);
    }
    if (!raw.trim()) {
      return { payload: {}, sessionId: nextSession };
    }
    const ct = (res.headers.get("content-type") || "").toLowerCase();
    return { payload: parseRpcPayload(raw, ct), sessionId: nextSession };
  } finally {
    clearTimeout(timer);
  }
}

function extractToolResult(rpc: Record<string, unknown>): Record<string, unknown> {
  if (rpc.error && typeof rpc.error === "object") {
    const err = rpc.error as { message?: string; code?: number };
    throw new Error(err.message || `MCP JSON-RPC error ${err.code ?? ""}`);
  }
  const result = (rpc.result || {}) as Record<string, unknown>;
  if (result.isError) {
    const content = Array.isArray(result.content) ? result.content : [];
    const text = content
      .map((c) => (c && typeof c === "object" ? String((c as { text?: unknown }).text ?? "") : ""))
      .filter(Boolean)
      .join(" ");
    throw new Error(text || "MCP tool returned error");
  }
  if (result.structuredContent && typeof result.structuredContent === "object") {
    return result.structuredContent as Record<string, unknown>;
  }
  const content = Array.isArray(result.content) ? result.content : [];
  for (const item of content) {
    if (!item || typeof item !== "object") continue;
    const text = (item as { text?: unknown }).text;
    if (typeof text !== "string" || !text.trim()) continue;
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === "object") {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return { text };
    }
  }
  return result;
}

export async function callMcpTool(
  name: string,
  args: Record<string, unknown> = {},
  opts?: { timeoutMs?: number },
): Promise<Record<string, unknown>> {
  const cfg = getMcpConfig();
  if (!cfg) {
    throw new Error("BROKER_MCP_URL is not configured");
  }
  const timeoutMs = opts?.timeoutMs ?? 60_000;
  const callBody = {
    jsonrpc: "2.0",
    id: crypto.randomUUID(),
    method: "tools/call",
    params: { name, arguments: args },
  };

  try {
    const { payload } = await postRpc(cfg, callBody, { timeoutMs });
    return extractToolResult(payload);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // Stateful Streamable HTTP servers may require initialize before tools/call.
    if (!/session|initialize|400/i.test(msg)) {
      throw err;
    }
    const init = await postRpc(
      cfg,
      {
        jsonrpc: "2.0",
        id: crypto.randomUUID(),
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "bujattung-edge", version: "1.0.0" },
        },
      },
      { timeoutMs: 15_000 },
    );
    await postRpc(
      cfg,
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { sessionId: init.sessionId, timeoutMs: 10_000 },
    ).catch(() => null);
    const { payload } = await postRpc(cfg, callBody, {
      sessionId: init.sessionId,
      timeoutMs,
    });
    return extractToolResult(payload);
  }
}

export async function checkMcpHealth(timeoutMs = 5_000): Promise<{
  online: boolean;
  data?: Record<string, unknown>;
}> {
  const cfg = getMcpConfig();
  if (!cfg) return { online: false };
  try {
    const parsed = new URL(cfg.url);
    parsed.pathname = "/health";
    parsed.search = "";
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(parsed.toString(), { signal: ctrl.signal });
      if (!res.ok) return { online: false };
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      return { online: data?.ok === true, data };
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return { online: false };
  }
}
