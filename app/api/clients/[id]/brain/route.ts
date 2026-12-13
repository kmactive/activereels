import { db, signPaths } from "@/lib/supabase";
import { fail, ok } from "@/lib/http";
import { loadProfile, saveProfile } from "@/lib/brain";
import { completeness, missingSections, type BrandProfile } from "@/lib/brand";

/** Everything the Brand Brain knows + the onboarding chat. */
export async function GET(_req: Request, ctx: RouteContext<"/api/clients/[id]/brain">) {
  try {
    const { id } = await ctx.params;
    const [profile, { data: messages }, { data: sources }] = await Promise.all([
      loadProfile(id),
      db().from("brain_messages").select("id,role,content,source_ids,created_at").eq("client_id", id).order("id").limit(400),
      db().from("brand_sources").select("id,kind,title,url,storage_path,mime_type,status,summary,error,created_at").eq("client_id", id).order("created_at", { ascending: false }),
    ]);
    const urls = await signPaths((sources ?? []).filter((s) => s.kind === "image" || s.kind === "video").map((s) => s.storage_path));
    return ok({
      profile,
      completeness: completeness(profile),
      missing: missingSections(profile),
      messages: messages ?? [],
      sources: (sources ?? []).map(({ storage_path, ...s }) => ({ ...s, preview_url: storage_path ? urls[storage_path] ?? null : null })),
    });
  } catch (e) {
    return fail(e);
  }
}

/** Manual edits to the strategy. */
export async function PUT(req: Request, ctx: RouteContext<"/api/clients/[id]/brain">) {
  try {
    const { id } = await ctx.params;
    const { profile } = (await req.json()) as { profile: BrandProfile };
    if (!profile || typeof profile !== "object" || JSON.stringify(profile).length > 200_000) return fail("Invalid profile", 400);
    const score = await saveProfile(id, profile);
    return ok({ completeness: score, missing: missingSections(profile) });
  } catch (e) {
    return fail(e);
  }
}

/** Start the interview over (keeps uploads and the profile). */
export async function DELETE(_req: Request, ctx: RouteContext<"/api/clients/[id]/brain">) {
  try {
    const { id } = await ctx.params;
    await db().from("brain_messages").delete().eq("client_id", id);
    return ok({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
