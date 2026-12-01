import { db, signPaths } from "@/lib/supabase";
import { fail, ok } from "@/lib/http";

export async function GET(_req: Request, ctx: RouteContext<"/api/clients/[id]/clips">) {
  try {
    const { id } = await ctx.params;
    const { data: clips, error } = await db()
      .from("clips")
      .select("id,name,folder_path,duration_s,width,height,status,error,thumb_path,proxy_path")
      .eq("client_id", id)
      .order("folder_path")
      .order("name");
    if (error) throw error;
    const { data: counts } = await db().from("moments").select("clip_id").eq("client_id", id);
    const perClip = new Map<string, number>();
    for (const m of counts ?? []) perClip.set(m.clip_id, (perClip.get(m.clip_id) ?? 0) + 1);
    const urls = await signPaths((clips ?? []).flatMap((c) => [c.thumb_path, c.proxy_path]));
    return ok({
      clips: (clips ?? []).map(({ thumb_path, proxy_path, ...c }) => ({
        ...c,
        thumb_url: thumb_path ? urls[thumb_path] : null,
        proxy_url: proxy_path ? urls[proxy_path] : null,
        moment_count: perClip.get(c.id) ?? 0,
      })),
    });
  } catch (e) {
    return fail(e);
  }
}
