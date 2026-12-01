import "server-only";
import { after } from "next/server";
import { db } from "./supabase";
import { launchIndexer, stopSandbox } from "./sandbox";

const STALE_MS = 4 * 60 * 1000;

type RunRow = {
  id: string;
  client_id: string;
  status: string;
  total_clips: number;
  done_clips: number;
  failed_clips: number;
  heartbeat_at: string | null;
  started_at: string;
  sandbox_name: string | null;
  [k: string]: unknown;
};

/** Adds an ETA, and quietly restarts the worker if it went silent (sandbox timed out or crashed). */
export async function runWithEta(run: RunRow, { resume = true } = {}) {
  const remaining = run.total_clips - run.done_clips - run.failed_clips;
  let eta: number | null = null;
  if (run.status === "running" && run.done_clips > 0) {
    const elapsed = (Date.now() - new Date(run.started_at).getTime()) / 60000;
    eta = Math.max(1, Math.round((elapsed / run.done_clips) * remaining));
  }
  if (run.status === "running" && remaining <= 0) {
    await db().from("index_runs").update({ status: "done", finished_at: new Date().toISOString() }).eq("id", run.id);
    await stopSandbox(run.sandbox_name);
    return { ...run, status: "done", eta_minutes: 0 };
  }
  const stale = !run.heartbeat_at || Date.now() - new Date(run.heartbeat_at).getTime() > STALE_MS;
  if (resume && run.status === "running" && remaining > 0 && stale) {
    // Claim the restart so two open tabs don't both start a sandbox.
    let q = db().from("index_runs").update({ heartbeat_at: new Date().toISOString(), message: "Resuming…" }).eq("id", run.id);
    q = run.heartbeat_at ? q.eq("heartbeat_at", run.heartbeat_at) : q.is("heartbeat_at", null);
    const { data } = await q.select("id");
    if (data?.length) {
      await stopSandbox(run.sandbox_name);
      after(() =>
        launchIndexer(run.id).catch(async (e) => {
          await db().from("index_runs").update({ message: `Couldn't resume: ${e.message}` }).eq("id", run.id);
        }),
      );
    }
  }
  return { ...run, eta_minutes: eta };
}
