import { db, signPaths } from "@/lib/supabase";
import { embed, toPgVector } from "@/lib/gemini";
import { fail, ok } from "@/lib/http";

export async function GET(req: Request, ctx: RouteContext<"/api/clients/[id]/search">) {
  try {
    const { id } = await ctx.params;
    const url = new URL(req.url);
    const q = (url.searchParams.get("q") || "").trim();
    const clipId = url.searchParams.get("clip");
    let rows: Record<string, unknown>[] = [];
    if (clipId) {
      const { data, error } = await db().from("moments").select("*").eq("clip_id", clipId).order("start_s");
      if (error) throw error;
      rows = data ?? [];
    } else {
      if (!q) return ok({ moments: [] });
      const [vec] = await embed([q], "RETRIEVAL_QUERY", id);
      const { data, error } = await db().rpc("match_moments", { p_client_id: id, p_embedding: toPgVector(vec), p_limit: 48 });
      if (error) throw error;
      rows = data ?? [];
    }
    const clipIds = [...new Set(rows.map((r) => r.clip_id as string))];
    const { data: clips } = clipIds.length
      ? await db().from("clips").select("id,name,proxy_path").in("id", clipIds)
      : { data: [] as { id: string; name: string; proxy_path: string | null }[] };
    const clipMap = new Map((clips ?? []).map((c) => [c.id, c]));
    const urls = await signPaths([...rows.map((r) => r.thumb_path as string), ...(clips ?? []).map((c) => c.proxy_path)]);
    return ok({
      moments: rows.map((r) => {
        const clip = clipMap.get(r.clip_id as string);
        const { embedding: _e, ...rest } = r;
        void _e;
        return {
          ...rest,
          start_s: Number(r.start_s),
          end_s: Number(r.end_s),
          clip_name: clip?.name,
          thumb_url: r.thumb_path ? urls[r.thumb_path as string] : null,
          proxy_url: clip?.proxy_path ? urls[clip.proxy_path] : null,
        };
      }),
    });
  } catch (e) {
    return fail(e);
  }
}
