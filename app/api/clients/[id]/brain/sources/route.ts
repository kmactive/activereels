import { db } from "@/lib/supabase";
import { fail, ok } from "@/lib/http";
import { analyzeSource } from "@/lib/brain";

export const maxDuration = 300;

/** Add a link or pasted note, or (with source_id) read a file that was just uploaded. */
export async function POST(req: Request, ctx: RouteContext<"/api/clients/[id]/brain/sources">) {
  try {
    const { id } = await ctx.params;
    const body = await req.json();
    let sourceId: string | null = body.source_id ? String(body.source_id) : null;
    if (!sourceId) {
      if (body.url) {
        let url: URL;
        try {
          url = new URL(String(body.url).trim());
        } catch {
          return fail("That doesn't look like a link.", 400);
        }
        const { data, error } = await db().from("brand_sources").insert({ client_id: id, kind: "link", url: url.toString(), title: url.hostname + url.pathname.slice(0, 60) }).select("id").single();
        if (error) throw error;
        sourceId = data.id;
      } else if (body.note) {
        const { data, error } = await db().from("brand_sources").insert({ client_id: id, kind: "note", title: String(body.title || "Notes").slice(0, 120), summary: String(body.note).slice(0, 20000) }).select("id").single();
        if (error) throw error;
        sourceId = data.id;
      } else return fail("Nothing to add.", 400);
    }
    const { data: src } = await db().from("brand_sources").select("client_id,kind").eq("id", sourceId).single();
    if (!src || src.client_id !== id) return fail("Not found", 404);
    if (src.kind === "audio") {
      await db().from("brand_sources").update({ status: "ready", summary: "Music track saved to the library." }).eq("id", sourceId);
      return ok({ sourceId, summary: "Music track saved." });
    }
    const result = await analyzeSource(sourceId!);
    return ok({ sourceId, ...result });
  } catch (e) {
    return fail(e);
  }
}
