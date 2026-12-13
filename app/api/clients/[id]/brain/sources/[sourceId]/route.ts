import { db, BUCKET } from "@/lib/supabase";
import { fail, ok } from "@/lib/http";

export async function DELETE(_req: Request, ctx: RouteContext<"/api/clients/[id]/brain/sources/[sourceId]">) {
  try {
    const { id, sourceId } = await ctx.params;
    const { data } = await db().from("brand_sources").select("storage_path").eq("id", sourceId).eq("client_id", id).maybeSingle();
    if (data?.storage_path) await db().storage.from(BUCKET).remove([data.storage_path]);
    await db().from("brand_sources").delete().eq("id", sourceId).eq("client_id", id);
    return ok({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
