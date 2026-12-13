import { after } from "next/server";
import { db } from "@/lib/supabase";
import { listVideos } from "@/lib/google";
import { launchIndexer, stopSandbox } from "@/lib/sandbox";
import { fail, ok } from "@/lib/http";
import { clipQuota, limitMessage } from "@/lib/quota";

export const maxDuration = 300;

/** Scan the client's Drive folder, queue new clips, start a background indexer. */
export async function POST(_req: Request, ctx: RouteContext<"/api/clients/[id]/index">) {
  try {
    const { id } = await ctx.params;
    const { data: client, error } = await db().from("clients").select("*").eq("id", id).single();
    if (error) throw error;

    const { data: active } = await db()
      .from("index_runs")
      .select("id")
      .eq("client_id", id)
      .in("status", ["queued", "listing", "running"])
      .limit(1)
      .maybeSingle();
    if (active) return ok({ runId: active.id, alreadyRunning: true });

    const quota = await clipQuota();
    if (quota.remaining === 0) return fail(limitMessage(quota), 429);

    const videos = await listVideos(client.drive_folder_id, client.google_connection_id);
    if (!videos.length) return fail("No videos found in that folder (or its subfolders).", 400);

    for (let i = 0; i < videos.length; i += 500) {
      const rows = videos.slice(i, i + 500).map((v) => ({
        client_id: id,
        drive_file_id: v.id,
        name: v.name,
        folder_path: v.folderPath,
        mime_type: v.mimeType,
        size_bytes: v.size ? Number(v.size) : null,
        duration_s: v.durationMs ? v.durationMs / 1000 : null,
        width: v.width ?? null,
        height: v.height ?? null,
      }));
      const { error: upErr } = await db().from("clips").upsert(rows, { onConflict: "client_id,drive_file_id", ignoreDuplicates: true });
      if (upErr) throw upErr;
    }
    // Give earlier failures another go.
    await db().from("clips").update({ status: "pending", attempts: 0 }).eq("client_id", id).in("status", ["failed", "processing"]);
    const { count: todo } = await db().from("clips").select("id", { count: "exact", head: true }).eq("client_id", id).eq("status", "pending");

    const { data: run, error: runErr } = await db()
      .from("index_runs")
      .insert({ client_id: id, status: todo ? "running" : "done", total_clips: todo ?? 0, heartbeat_at: new Date().toISOString(), finished_at: todo ? null : new Date().toISOString() })
      .select()
      .single();
    if (runErr) throw runErr;

    if (todo) {
      after(() =>
        launchIndexer(run.id).catch(async (e) => {
          await db().from("index_runs").update({ status: "failed", message: e.message }).eq("id", run.id);
        }),
      );
    }
    return ok({ runId: run.id, found: videos.length, toIndex: todo ?? 0 });
  } catch (e) {
    return fail(e);
  }
}

/** Stop indexing. */
export async function DELETE(_req: Request, ctx: RouteContext<"/api/clients/[id]/index">) {
  try {
    const { id } = await ctx.params;
    const { data: runs } = await db().from("index_runs").select("id,sandbox_name").eq("client_id", id).in("status", ["queued", "listing", "running"]);
    for (const r of runs ?? []) {
      await db().from("index_runs").update({ status: "stopped", finished_at: new Date().toISOString() }).eq("id", r.id);
      await stopSandbox(r.sandbox_name);
    }
    await db().from("clips").update({ status: "pending" }).eq("client_id", id).eq("status", "processing");
    return ok({ stopped: runs?.length ?? 0 });
  } catch (e) {
    return fail(e);
  }
}
