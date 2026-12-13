import { db } from "@/lib/supabase";
import { assembleDrafts } from "@/lib/assemble";
import { fail, ok } from "@/lib/http";
import { loadProfile } from "@/lib/brain";

export const maxDuration = 120;

export async function GET(_req: Request, ctx: RouteContext<"/api/clients/[id]/briefs">) {
  try {
    const { id } = await ctx.params;
    const { data, error } = await db()
      .from("briefs")
      .select("*, drafts(id,variant,label,status)")
      .eq("client_id", id)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw error;
    return ok({ briefs: data });
  } catch (e) {
    return fail(e);
  }
}

/** Create a brief and auto-assemble 3 alternative drafts. */
export async function POST(req: Request, ctx: RouteContext<"/api/clients/[id]/briefs">) {
  try {
    const { id } = await ctx.params;
    const body = await req.json();
    const hook = String(body.hook || "").trim();
    const lines = (Array.isArray(body.lines) ? body.lines : []).map((l: unknown) => String(l).trim()).filter(Boolean).slice(0, 6);
    const length_s = [15, 30, 45].includes(Number(body.length_s)) ? Number(body.length_s) : 30;
    const music = body.music !== false;
    if (!hook) return fail("Add a hook first.", 400);

    const { data: client, error } = await db().from("clients").select("*").eq("id", id).single();
    if (error) throw error;
    const { count } = await db().from("moments").select("id", { count: "exact", head: true }).eq("client_id", id);
    if (!count) return fail("This client's library is empty. Index their footage first.", 400);

    const drafts = await assembleDrafts(client, { hook, lines, length_s, music }, await loadProfile(id));
    const { data: brief, error: bErr } = await db()
      .from("briefs")
      .insert({ client_id: id, hook, lines, length_s, music, aspect: "9:16", pillar: body.pillar || null })
      .select()
      .single();
    if (bErr) throw bErr;
    const { error: dErr } = await db()
      .from("drafts")
      .insert(drafts.map((d) => ({ brief_id: brief.id, client_id: id, variant: d.variant, label: d.label, timeline: d.timeline })));
    if (dErr) throw dErr;
    return ok({ briefId: brief.id });
  } catch (e) {
    return fail(e);
  }
}
