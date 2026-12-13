import { db } from "@/lib/supabase";
import { fail, ok } from "@/lib/http";
import { loadProfile, saveProfile } from "@/lib/brain";
import { mergeProfile } from "@/lib/brand";

/** Approve a draft or ask for changes. Feedback is remembered so the next batch is better. */
export async function POST(req: Request, ctx: RouteContext<"/api/drafts/[id]/review">) {
  try {
    const { id } = await ctx.params;
    const body = await req.json().catch(() => ({}));
    const status = body.status === "approved" ? "approved" : body.status === "needs_changes" ? "needs_changes" : "new";
    const note = String(body.note ?? "").trim().slice(0, 500);
    const { data: draft, error } = await db().from("drafts").select("id,client_id,variant,label,briefs(hook,pillar)").eq("id", id).single();
    if (error) throw error;
    await db().from("drafts").update({ review_status: status }).eq("id", id);
    if (status !== "new") {
      const brief = draft.briefs as unknown as { hook: string; pillar: string | null } | null;
      await db().from("brand_learnings").insert({ client_id: draft.client_id, kind: status, detail: { draft_id: id, variant: draft.label, hook: brief?.hook, pillar: brief?.pillar, note } });
      if (note) {
        const profile = await loadProfile(draft.client_id);
        const lesson = status === "approved" ? `Liked (${draft.label}): ${note}` : `Fix next time: ${note}`;
        await saveProfile(draft.client_id, mergeProfile(profile, { learned: [lesson] }, { append: true }));
      }
    }
    return ok({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
