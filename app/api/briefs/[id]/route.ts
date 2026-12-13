import { db, signPaths } from "@/lib/supabase";
import { fail, ok } from "@/lib/http";
import { normalize } from "@/lib/edit";
import type { Timeline } from "@/lib/types";

export async function GET(_req: Request, ctx: RouteContext<"/api/briefs/[id]">) {
  try {
    const { id } = await ctx.params;
    const { data: brief, error } = await db().from("briefs").select("*, clients(id,name,person_name)").eq("id", id).single();
    if (error) throw error;
    const { data: drafts, error: dErr } = await db().from("drafts").select("*").eq("brief_id", id).order("variant");
    if (dErr) throw dErr;
    for (const d of drafts ?? []) d.timeline = normalize(d.timeline as Timeline);
    const urls = await signPaths((drafts ?? []).flatMap((d) => (d.timeline as Timeline).shots.flatMap((s) => [s.thumb_path, s.proxy_path]).concat((d.timeline as Timeline).audio.map((a) => a.storage_path))));
    for (const d of drafts ?? []) {
      for (const s of (d.timeline as Timeline).shots) {
        s.thumb_url = s.thumb_path ? urls[s.thumb_path] : null;
        s.proxy_url = s.proxy_path ? urls[s.proxy_path] : null;
      }
      for (const a of (d.timeline as Timeline).audio) a.url = urls[a.storage_path] ?? null;
    }
    return ok({ brief, drafts });
  } catch (e) {
    return fail(e);
  }
}
