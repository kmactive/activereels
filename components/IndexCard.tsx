"use client";
import { useEffect, useState } from "react";
import { Loader2, Play, RefreshCw, Square, CheckCircle2, AlertTriangle } from "lucide-react";
import { api } from "@/lib/api";
import type { ClipQuota, IndexRun } from "@/lib/types";

export function IndexCard({ clientId, clientName, initial, totalCost, quota, onProgress }: {
  clientId: string; clientName: string; initial: IndexRun | null; totalCost: number; quota: ClipQuota | null; onProgress: () => void;
}) {
  const [run, setRun] = useState<IndexRun | null>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const active = run && ["queued", "listing", "running"].includes(run.status);

  useEffect(() => {
    if (!active || !run) return;
    let last = run.done_clips;
    const t = setInterval(async () => {
      try {
        const { run: r } = await api<{ run: IndexRun }>(`/api/runs/${run.id}`);
        setRun(r);
        if (r.done_clips !== last || r.status !== "running") {
          last = r.done_clips;
          onProgress();
        }
      } catch {}
    }, 8000);
    return () => clearInterval(t);
  }, [active, run?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = async () => {
    setBusy(true);
    setError("");
    try {
      const r = await api<{ runId: string; toIndex: number; found: number }>(`/api/clients/${clientId}/index`, { method: "POST" });
      const { run: fresh } = await api<{ run: IndexRun }>(`/api/runs/${r.runId}`);
      setRun(fresh);
      onProgress();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const stop = async () => {
    setBusy(true);
    await api(`/api/clients/${clientId}/index`, { method: "DELETE" }).catch(() => {});
    setRun((r) => (r ? { ...r, status: "stopped" } : r));
    setBusy(false);
  };

  const pct = run && run.total_clips ? Math.round(((run.done_clips + run.failed_clips) / run.total_clips) * 100) : 0;
  const cost = Number(run?.est_cost_usd || 0);

  return (
    <div className="panel p-6 relative overflow-hidden">
      {active && <div className="absolute inset-x-0 top-0 h-0.5 bg-teal-glow/80 shadow-glow" style={{ width: `${Math.max(pct, 3)}%` }} />}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="size-11 rounded-2xl grid place-items-center bg-teal-glow/10 text-teal-glow">
            {active ? <Loader2 className="size-5 animate-spin" /> : run?.status === "done" ? <CheckCircle2 className="size-5" /> : <Play className="size-5" />}
          </div>
          <div>
            {!run && <p className="font-medium">Index {clientName}&apos;s footage</p>}
            {active && run && (
              <p className="font-medium">
                Indexing {clientName}, {run.done_clips} of {run.total_clips} clips
                {run.eta_minutes ? `, about ${run.eta_minutes} min left` : ""}.{" "}
                <span className="muted font-normal">You can close this tab.</span>
              </p>
            )}
            {run?.status === "done" && <p className="font-medium">Library is up to date</p>}
            {run?.status === "stopped" && <p className="font-medium">Indexing paused</p>}
            {run?.status === "failed" && <p className="font-medium">Indexing hit a problem</p>}
            <p className="text-sm muted mt-0.5">
              {!run && "We'll make light preview copies, watch every clip and log the best moments. Originals are never changed."}
              {run && `Indexed ${run.done_clips} clips${run.failed_clips ? ` · ${run.failed_clips} couldn't be read` : ""} · est. cost $${cost.toFixed(2)} this run · $${totalCost.toFixed(2)} all-time`}
            </p>
            {run?.message && <p className="text-xs muted mt-1">{run.message}</p>}
            {quota && quota.limit > 0 && (
              <p className="text-xs muted mt-1">
                {Math.min(quota.used, quota.limit)} of {quota.limit} clips used this month (all clients). Resets{" "}
                {new Date(quota.resetsAt).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" })}.
              </p>
            )}
          </div>
        </div>
        <div className="flex gap-2">
          {active ? (
            <button className="btn btn-ghost" onClick={stop} disabled={busy}><Square className="size-4" /> Pause</button>
          ) : (
            <button className="btn btn-primary" onClick={start} disabled={busy || quota?.remaining === 0}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : run ? <RefreshCw className="size-4" /> : <Play className="size-4" />}
              {busy ? "Scanning Drive…" : run ? (run.status === "done" ? "Check for new clips" : "Resume indexing") : "Start indexing"}
            </button>
          )}
        </div>
      </div>
      {error && (
        <p className="mt-4 text-sm text-rose-400 flex items-start gap-2"><AlertTriangle className="size-4 mt-0.5 shrink-0" /> {error}</p>
      )}
    </div>
  );
}
