import { db, signPaths } from "@/lib/supabase";
import { fail, ok } from "@/lib/http";
import { mergeEdit } from "@/lib/edit";
import type { Timeline } from "@/lib/types";

/** One draft with its brief, client and signed media URLs, for the editor. */
export async function GET(_req: Request, ctx: RouteContext<"/api/drafts/[id]">) {
  try {
    const { id } = await ctx.params;
    const { data: draft, error } = await db()
      .from("drafts")
      .select("*, briefs(id,hook,lines,length_s), clients(id,name,person_name)")
      .eq("id", id)
      .single();
    if (error) throw error;
    const timeline = draft.timeline as Timeline;
    const clipIds = [...new Set(timeline.shots.map((s) => s.clip_id))];
    const { data: clips } = clipIds.length
      ? await db().from("clips").select("id,duration_s").in("id", clipIds)
      : { data: [] as { id: string; duration_s: number | null }[] };
    const urls = await signPaths(timeline.shots.flatMap((s) => [s.thumb_path, s.proxy_path]));
    for (const s of timeline.shots) {
      s.thumb_url = s.thumb_path ? urls[s.thumb_path] : null;
      s.proxy_url = s.proxy_path ? urls[s.proxy_path] : null;
    }
    const clipDurations = Object.fromEntries((clips ?? []).map((c) => [c.id, c.duration_s == null ? null : Number(c.duration_s)]));
    return ok({ draft, clipDurations });
  } catch (e) {
    return fail(e);
  }
}

/** Save edits. Footage is re-read from the database so the browser can't point a shot at another client's clips. */
export async function PATCH(req: Request, ctx: RouteContext<"/api/drafts/[id]">) {
  try {
    const { id } = await ctx.params;
    const body = await req.json();
    const { data: draft, error } = await db().from("drafts").select("id,client_id,timeline,status").eq("id", id).single();
    if (error) throw error;
    if (draft.status === "exported") return fail("This draft was already exported. Make a new draft to change it.", 409);

    const { timeline, momentIds } = mergeEdit(draft.timeline as Timeline, body.timeline as Timeline);

    const { data: moments, error: mErr } = await db()
      .from("moments")
      .select("id,clip_id,start_s,end_s,description,framing,shows_person,thumb_path")
      .eq("client_id", draft.client_id)
      .in("id", momentIds);
    if (mErr) throw mErr;
    const mMap = new Map((moments ?? []).map((m) => [m.id, m]));
    const clipIds = [...new Set((moments ?? []).map((m) => m.clip_id))];
    const { data: clips, error: cErr } = await db()
      .from("clips")
      .select("id,name,drive_file_id,proxy_path,duration_s")
      .eq("client_id", draft.client_id)
      .in("id", clipIds.length ? clipIds : ["00000000-0000-0000-0000-000000000000"]);
    if (cErr) throw cErr;
    const cMap = new Map((clips ?? []).map((c) => [c.id, c]));

    for (const s of timeline.shots) {
      const m = mMap.get(s.moment_id);
      const c = m && cMap.get(m.clip_id);
      if (!m || !c) return fail("One of the shots uses footage that isn't in this client's library.", 400);
      const dur = Math.round((s.end - s.start) * 100) / 100;
      const clipLen = c.duration_s == null ? null : Number(c.duration_s);
      if (clipLen != null && s.in_s + dur > clipLen + 0.05) {
        s.in_s = Math.max(0, Math.round((clipLen - dur) * 100) / 100);
      }
      s.out_s = Math.round((s.in_s + dur) * 100) / 100;
      s.clip_id = c.id;
      s.clip_name = c.name;
      s.drive_file_id = c.drive_file_id;
      s.proxy_path = c.proxy_path;
      s.thumb_path = m.thumb_path;
      s.description = m.description;
      s.framing = m.framing;
      s.shows_person = m.shows_person;
    }

    const { error: uErr } = await db().from("drafts").update({ timeline, updated_at: new Date().toISOString() }).eq("id", id);
    if (uErr) throw uErr;
    return ok({ ok: true });
  } catch (e) {
    return fail(e, e instanceof Error && /Invalid timeline|count changed/.test(e.message) ? 400 : 500);
  }
}
