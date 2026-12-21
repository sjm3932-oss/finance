"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { invokeEdge } from "@/lib/edge";
import { Badge, Card, StatusBanner } from "@/components/ui";

type Job = {
  id: string;
  status: string;
  error?: string | null;
  result?: {
    accounts?: Array<{
      currency: string;
      holdings: number;
      cash: number;
      trades?: number;
    }>;
  } | null;
};

export function TossSyncPanel() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [workerIp, setWorkerIp] = useState<string | null>(null);
  const [workerOnline, setWorkerOnline] = useState(false);
  const pollTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    invokeEdge<{
      worker_ip?: string | null;
      worker_online?: boolean;
    }>("toss-sync", { probe: true })
      .then((res) => {
        if (!mountedRef.current) return;
        setWorkerIp(res.worker_ip ?? null);
        setWorkerOnline(!!res.worker_online);
      })
      .catch(() => {
        if (!mountedRef.current) return;
        setWorkerOnline(false);
      });
    return () => {
      mountedRef.current = false;
      if (pollTimerRef.current !== null) {
        window.clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, []);

  function showJobResult(job: Job): boolean {
    if (job.status === "ok") {
      const parts = (job.result?.accounts || []).map((a) => {
        const trades = Number(a.trades || 0);
        const extra = trades ? ` · 체결 ${trades}건` : "";
        return `${a.currency} ${a.holdings}종목 · 현금 ${a.cash}${extra}`;
      });
      setMsg(
        parts.length
          ? `동기화 완료. ${parts.join(" / ")}`
          : "토스 계좌는 연결됐지만 보유 종목이 없습니다."
      );
      router.refresh();
      return true;
    }
    if (job.status === "error") {
      setMsg(null);
      setErr(job.error || "동기화 실패");
      return true;
    }
    return false;
  }

  function pollJob(jobId: string) {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    let n = 0;
    let consecutiveErrors = 0;
    const tick = async () => {
      if (!mountedRef.current) return;
      n += 1;
      try {
        const res = await invokeEdge<{ job?: Job }>("toss-sync", { job_id: jobId });
        if (!mountedRef.current) return;
        consecutiveErrors = 0;
        const job = res.job;
        if (!job) return;
        if (showJobResult(job)) return;
        if (n > 40) {
          setMsg(null);
          setErr(
            "클라우드 워커가 작업을 가져가지 않았습니다. 고정 IP VM에서 toss-sync-worker 가 켜져 있는지 확인하세요."
          );
          return;
        }
        setMsg(
          job.status === "running"
            ? "클라우드 워커가 토스 잔고·체결을 가져오는 중…"
            : "클라우드 워커 대기 중…"
        );
        pollTimerRef.current = window.setTimeout(() => void tick(), 2000);
      } catch (e) {
        if (!mountedRef.current) return;
        consecutiveErrors += 1;
        if (consecutiveErrors >= 3 || n > 40) {
          setMsg(null);
          setErr(
            e instanceof Error
              ? `동기화 상태 확인 실패: ${e.message}`
              : "동기화 상태 확인에 실패했습니다."
          );
          return;
        }
        pollTimerRef.current = window.setTimeout(() => void tick(), 2500);
      }
    };
    void tick();
  }

  function sync() {
    start(async () => {
      setErr(null);
      setMsg("토스증권에 연결하는 중…");
      try {
        const res = await invokeEdge<{
          mode?: string;
          job_id?: string;
          job?: Job;
          worker_online?: boolean;
          worker_ip?: string | null;
        }>("toss-sync", {});
        if (res.worker_ip) setWorkerIp(res.worker_ip);
        setWorkerOnline(!!res.worker_online);
        if (res.job && showJobResult(res.job)) return;
        if (!res.job_id) throw new Error("작업 ID가 없습니다.");
        if (!res.worker_online) {
          setMsg(null);
          setErr(
            `클라우드 워커가 꺼져 있습니다.${res.worker_ip ? ` 등록 IP ${res.worker_ip}` : ""} 고정 IP VM에서 워커를 켜세요.`
          );
          return;
        }
        pollJob(res.job_id);
      } catch (e) {
        setMsg(null);
        setErr(e instanceof Error ? e.message : "동기화 실패");
      }
    });
  }

  return (
    <Card>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[15px] font-extrabold tracking-tight text-ink">
          토스증권 동기화
        </h2>
        {workerIp ? (
          <Badge tone={workerOnline ? "brand" : "neutral"}>
            {workerOnline ? "온라인" : "오프라인"}
          </Badge>
        ) : null}
      </div>
      <p className="mt-1 text-sm text-muted">
        워커가 켜져 있으면 매일 오전 6시·오후 4시(한국 시간)에 잔고와 체결을
        가져옵니다. 지금 당장 반영하려면 아래 버튼을 누르세요.
      </p>
      {workerIp ? (
        <p className="mt-2.5 rounded-xl bg-surface-subtle px-3 py-2 font-mono text-xs font-extrabold text-ink">
          워커 IP {workerIp}
        </p>
      ) : (
        <p className="mt-2 text-xs text-muted">클라우드 워커가 아직 접속하지 않았습니다.</p>
      )}
      <button
        type="button"
        onClick={sync}
        disabled={pending}
        className="mt-3 w-full rounded-xl bg-brand px-4 py-3 text-sm font-extrabold text-white transition hover:bg-brand-dark press-card disabled:opacity-60"
      >
        {pending ? "처리 중…" : "지금 동기화"}
      </button>
      {msg ? (
        <StatusBanner tone="success" className="mt-2.5">
          {msg}
        </StatusBanner>
      ) : null}
      {err ? (
        <StatusBanner tone="error" className="mt-2.5">
          {err}
        </StatusBanner>
      ) : null}
    </Card>
  );
}
