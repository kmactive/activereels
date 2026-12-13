import { db, signPaths } from "@/lib/supabase";
import { fail, ok } from "@/lib/http";
import { normalize, MAX_DURATION } from "@/lib/edit";
import type { Timeline } from "@/lib/types";

const NONE = ["00000000-0000-0000-0000-000000000000"];

/** One draft with its brief, client and signed media URLs, for the editor. */
export async function GET(_req: Request, ctx: RouteContext<"/api/drafts/[id]">) {
  try {
    const { id } = await ctx.params;
    const { data: draft, error } = await db()
      .from("drafts")
      .select("*, briefs(id,hook,lines,length_s,pillar), clients(id,name,person_name)")
      .eq("id", id)
      .single();
    if (error) throw error;
    const timeline = normalize(draft.timeline as Timeline);
    draft.timeline = timeline;
    const clipIds = [...new Set(timeline.shots.map((s) => s.clip_id))];
    const { data: clips } = clipIds.length
      ? await db().from("clips").select("id,duration_s").in("id", clipIds)
      : { data: [] as { id: string; duration_s: number | null }[] };
    const urls = await signPaths([...timeline.shots.flatMap((s) => [s.thumb_path, s.proxy_path]), ...timeline.audio.map((a) => a.storage_path)]);
    for (const s of timeline.shots) {
      s.thumb_url = s.thumb_path ? urls[s.thumb_path] : null;
      s.proxy_url = s.proxy_path ? urls[s.proxy_path] : null;
    }
    for (const a of timeline.audio) a.url = urls[a.storage_path] ?? null;
    const clipDurations = Object.fromEntries((clips ?? []).map((c) => [c.id, c.duration_s == null ? null : Number(c.duration_s)]));
    return ok({ draft, clipDurations });
  } catch (e) {
    return fail(e);
  }
}

/**
 * Save edits. Full creative freedom on the timeline, but every piece of media is re-read
 * from the database so a shot or song can only point at this client's own library.
 */
export async function PATCH(req: Request, ctx: RouteContext<"/api/drafts/[id]">) {
  try {
    const { id } = await ctx.params;
    const body = await req.json();
    if (JSON.stringify(body).length > 400_000) return fail("That edit is too large to save.", 400);
    const { data: draft, error } = await db().from("drafts").select("id,client_id,status").eq("id", id).single();
    if (error) throw error;
    if (draft.status === "exported") return fail("This draft was already exported. Make a new draft to change it.", 409);

    const timeline = normalize(body.timeline ?? {});
    if (!timeline.shots.length) return fail("A Reel needs at least one clip.", 400);
    if (timeline.shots.length > 120 || timeline.texts.length > 120 || timeline.audio.length > 8) return fail("Too many items on the timeline.", 400);
    if (timeline.duration > MAX_DURATION) return fail(`Reels can be up to ${MAX_DURATION / 60} minutes.`, 400);

    const clipIds = [...new Set(timeline.shots.map((s) => s.clip_id))];
    const momentIds = [...new Set(timeline.shots.map((s) => s.moment_id).filter((x): x is string => !!x))];
    const audioIds = [...new Set(timeline.audio.map((a) => a.audio_id))];
    const [{ data: clips, error: cErr }, { data: moments, error: mErr }, { data: audio, error: aErr }] = await Promise.all([
      db().from("clips").select("id,name,drive_file_id,proxy_path,thumb_path,duration_s").eq("client_id", draft.client_id).in("id", clipIds.length ? clipIds : NONE),
      db().from("moments").select("id,clip_id,description,framing,shows_person,thumb_path").eq("client_id", draft.client_id).in("id", momentIds.length ? momentIds : NONE),
      db().from("client_audio").select("id,name,storage_path,duration_s").eq("client_id", draft.client_id).in("id", audioIds.length ? audioIds : NONE),
    ]);
    if (cErr) throw cErr;
    if (mErr) throw mErr;
    if (aErr) throw aErr;
    const cMap = new Map((clips ?? []).map((c) => [c.id, c]));
    const mMap = new Map((moments ?? []).map((m) => [m.id, m]));
    const aMap = new Map((audio ?? []).map((a) => [a.id, a]));

    for (const s of timeline.shots) {
      const c = cMap.get(s.clip_id);
      if (!c) return fail("One of the clips isn't in this client's library.", 400);
      const m = s.moment_id ? mMap.get(s.moment_id) : null;
      if (s.moment_id && (!m || m.clip_id !== c.id)) s.moment_id = null;
      const clipLen = c.duration_s == null ? null : Number(c.duration_s);
      if (clipLen != null) {
        const len = s.out_s - s.in_s;
        if (s.out_s > clipLen + 0.05) {
          s.out_s = Math.round(clipLen * 100) / 100;
          s.in_s = Math.max(0, Math.round((clipLen - len) * 100) / 100);
        }
      }
      s.clip_name = c.name;
      s.drive_file_id = c.drive_file_id;
      s.proxy_path = c.proxy_path;
      s.thumb_path = m?.thumb_path ?? s.thumb_path ?? c.thumb_path ?? null;
      if (m) {
        s.description = m.description;
        s.framing = m.framing;
        s.shows_person = m.shows_person;
      }
      delete s.thumb_url;
      delete s.proxy_url;
    }
    timeline.audio = timeline.audio.filter((a) => aMap.has(a.audio_id));
    for (const a of timeline.audio) {
      const row = aMap.get(a.audio_id)!;
      a.storage_path = row.storage_path;
      a.name = row.name;
      if (row.duration_s) a.out_s = Math.min(a.out_s, Number(row.duration_s));
      delete a.url;
    }
    const clean = normalize(timeline);

    const { error: uErr } = await db().from("drafts").update({ timeline: clean, updated_at: new Date().toISOString() }).eq("id", id);
    if (uErr) throw uErr;
    return ok({ ok: true, duration: clean.duration });
  } catch (e) {
    return fail(e);
  }
}
