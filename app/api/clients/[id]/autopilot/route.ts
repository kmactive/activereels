import { after } from "next/server";
import { db, signPaths } from "@/lib/supabase";
import { fail, ok } from "@/lib/http";
import { runAutopilot } from "@/lib/autopilot";
import { loadProfile } from "@/lib/brain";
import { completeness } from "@/lib/brand";

export const maxDuration = 300;

/** Autopilot runs + the queue of auto-made Reels waiting for review. */
export async function GET(_req: Request, ctx: RouteContext<"/api/clients/[id]/autopilot">) {
  try {
    const { id } = await ctx.params;
    const [{ data: runs }, { data: briefs }, profile] = await Promise.all([
      db().from("autopilot_runs").select("id,status,requested,made,message,created_at,finished_at").eq("client_id", id).order("created_at", { ascending: false }).limit(10),
      db()
        .from("briefs")
        .select("id,hook,lines,pillar,angle,source,length_s,created_at, drafts(id,variant,label,status,review_status,timeline)")
        .eq("client_id", id)
        .order("created_at", { ascending: false })
        .limit(30),
      loadProfile(id),
    ]);
    // Only send what the queue needs: the first shot's thumbnail per draft.
    const thumbs = (briefs ?? []).flatMap((b) => (b.drafts ?? []).map((d) => d.timeline?.shots?.[0]?.thumb_path as string | null));
    const urls = await signPaths(thumbs);
    const queue = (briefs ?? []).map((b) => ({
      ...b,
      drafts: (b.drafts ?? [])
        .sort((x, y) => String(x.variant).localeCompare(String(y.variant)))
        .map(({ timeline, ...d }) => ({ ...d, shots: timeline?.shots?.length ?? 0, duration: timeline?.duration ?? 0, thumb_url: urls[timeline?.shots?.[0]?.thumb_path] ?? null })),
    }));
    return ok({ runs: runs ?? [], queue, completeness: completeness(profile), pillars: (profile.pillars ?? []).map((p) => p.name), defaultLength: profile.editing?.default_length_s ?? 30 });
  } catch (e) {
    return fail(e);
  }
}

/** Start: plan + edit N Reels from the strategy, in the background. */
export async function POST(req: Request, ctx: RouteContext<"/api/clients/[id]/autopilot">) {
  try {
    const { id } = await ctx.params;
    const body = await req.json().catch(() => ({}));
    const count = Math.min(6, Math.max(1, Math.round(Number(body.count) || 3)));
    const { count: moments } = await db().from("moments").select("id", { count: "exact", head: true }).eq("client_id", id);
    if (!moments) return fail("This client's library is empty. Index their footage first.", 400);
    const { data: busy } = await db().from("autopilot_runs").select("id,created_at").eq("client_id", id).eq("status", "running");
    const live = (busy ?? []).filter((r) => Date.now() - new Date(r.created_at).getTime() < 6 * 60_000);
    if (live.length) return fail("Autopilot is already making Reels for this client.", 409);
    // Anything older than the function limit died; close it out.
    for (const r of busy ?? []) await db().from("autopilot_runs").update({ status: "failed", message: "Timed out", finished_at: new Date().toISOString() }).eq("id", r.id);

    const plan = { length_s: Number(body.length_s) || undefined, topic: body.topic ? String(body.topic).slice(0, 300) : undefined, music: body.music !== false };
    const { data: run, error } = await db().from("autopilot_runs").insert({ client_id: id, status: "running", requested: count, made: 0, message: "Starting", plan }).select("id").single();
    if (error) throw error;
    after(() => runAutopilot(run.id));
    return ok({ runId: run.id });
  } catch (e) {
    return fail(e);
  }
}
