// Toss sync enqueue only. Open API calls run on a static-IP cloud worker.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {
  corsHeaders,
  json,
  requireCoupleUser,
  serviceClient,
} from "../_shared/gemini.ts";
import { callMcpTool, checkMcpHealth, getMcpConfig } from "../_shared/mcp.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  try {
    if (req.method !== "GET" && req.method !== "POST") {
      return json({ ok: false, error: "POST only" }, 405);
    }
    const { user } = await requireCoupleUser(req);
    const admin = serviceClient();

    if (req.method === "GET") {
      const [{ data: worker }, mcpHealth] = await Promise.all([
        admin
          .from("toss_sync_worker")
          .select("public_ip,seen_at")
          .eq("id", 1)
          .maybeSingle(),
        checkMcpHealth(),
      ]);
      const mcpEnabled = !!getMcpConfig();
      return json({
        ok: true,
        mode: mcpEnabled && mcpHealth.online ? "mcp" : "cloud-worker",
        mcp_enabled: mcpEnabled,
        mcp_online: mcpHealth.online,
        worker_ip: worker?.public_ip ?? null,
        worker_seen_at: worker?.seen_at ?? null,
      });
    }

    let body: Record<string, unknown> = {};
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      body = {};
    }

    if (body.probe) {
      const [{ data: worker }, mcpHealth] = await Promise.all([
        admin
          .from("toss_sync_worker")
          .select("public_ip,seen_at")
          .eq("id", 1)
          .maybeSingle(),
        checkMcpHealth(),
      ]);
      const seen = worker?.seen_at ? Date.parse(String(worker.seen_at)) : 0;
      const stale = !seen || Date.now() - seen > 2 * 60 * 1000;
      const mcpEnabled = !!getMcpConfig();
      const workerOnline = (!stale && !!worker?.public_ip) || (mcpEnabled && mcpHealth.online);
      return json({
        ok: true,
        mode: mcpEnabled && mcpHealth.online ? "mcp" : "cloud-worker",
        mcp_enabled: mcpEnabled,
        mcp_online: mcpHealth.online,
        worker_ip: worker?.public_ip ?? null,
        worker_seen_at: worker?.seen_at ?? null,
        worker_online: workerOnline,
      });
    }

    if (typeof body.job_id === "string" && body.job_id) {
      const { data: job, error } = await admin
        .from("toss_sync_jobs")
        .select("id,status,error,result,created_at,finished_at")
        .eq("id", body.job_id)
        .maybeSingle();
      if (error || !job) return json({ ok: false, error: "작업을 찾을 수 없습니다." }, 404);
      return json({ ok: true, job });
    }

    const mcpCfg = getMcpConfig();
    if (mcpCfg) {
      const now = new Date().toISOString();
      const { data: job, error } = await admin
        .from("toss_sync_jobs")
        .insert({ user_id: user.id, status: "running", started_at: now })
        .select("id,status,created_at")
        .single();
      if (error || !job) {
        return json({
          ok: false,
          error: error?.message || "작업을 넣지 못했습니다. 마이그레이션 0019 를 적용했는지 확인하세요.",
        }, 400);
      }
      try {
        const mcpRes = await callMcpTool("sync_broker_accounts", {
          broker: "toss",
          user_id: user.id,
        });
        const tossRes = (mcpRes.results as Record<string, unknown> | undefined)?.toss as
          | Record<string, unknown>
          | undefined;
        const tossErr = (mcpRes.errors as Record<string, unknown> | undefined)?.toss;
        if (!tossRes) {
          throw new Error(typeof tossErr === "string" && tossErr ? tossErr : "MCP toss sync failed");
        }
        const finishedAt = new Date().toISOString();
        await admin
          .from("toss_sync_jobs")
          .update({ status: "ok", result: tossRes, finished_at: finishedAt, error: null })
          .eq("id", job.id);
        return json({
          ok: true,
          mode: "mcp",
          ran: true,
          job_id: job.id,
          worker_online: true,
          worker_ip: typeof tossRes.egress_ip === "string" ? tossRes.egress_ip : null,
          job: {
            id: job.id,
            status: "ok",
            error: null,
            result: tossRes,
            created_at: job.created_at,
            finished_at: finishedAt,
          },
        });
      } catch (mcpErr) {
        const message = mcpErr instanceof Error ? mcpErr.message : String(mcpErr);
        const finishedAt = new Date().toISOString();
        await admin
          .from("toss_sync_jobs")
          .update({
            status: "error",
            error: message.slice(0, 800),
            finished_at: finishedAt,
          })
          .eq("id", job.id);
        return json({ ok: false, mode: "mcp", error: message, job_id: job.id }, 400);
      }
    }

    const { data: job, error } = await admin
      .from("toss_sync_jobs")
      .insert({ user_id: user.id, status: "queued" })
      .select("id,status,created_at")
      .single();
    if (error || !job) {
      return json({
        ok: false,
        error: error?.message || "작업을 넣지 못했습니다. 마이그레이션 0019 를 적용했는지 확인하세요.",
      }, 400);
    }

    const { data: worker } = await admin
      .from("toss_sync_worker")
      .select("public_ip,seen_at")
      .eq("id", 1)
      .maybeSingle();
    const seen = worker?.seen_at ? Date.parse(String(worker.seen_at)) : 0;
    const stale = !seen || Date.now() - seen > 2 * 60 * 1000;

    return json({
      ok: true,
      queued: true,
      job_id: job.id,
      worker_online: !stale && !!worker?.public_ip,
      worker_ip: worker?.public_ip ?? null,
    });
  } catch (e) {
    if (e instanceof Response) return e;
    return json({ ok: false, error: e instanceof Error ? e.message : "toss-sync failed" }, 500);
  }
});
