import { db, BUCKET, signPaths } from "@/lib/supabase";
import { fail, ok } from "@/lib/http";

/** The client's music library. */
export async function GET(_req: Request, ctx: RouteContext<"/api/clients/[id]/audio">) {
  try {
    const { id } = await ctx.params;
    const { data, error } = await db().from("client_audio").select("id,name,storage_path,duration_s,vibe,created_at").eq("client_id", id).order("created_at", { ascending: false });
    if (error) throw error;
    const urls = await signPaths((data ?? []).map((a) => a.storage_path));
    return ok({ audio: (data ?? []).map((a) => ({ ...a, duration_s: a.duration_s == null ? null : Number(a.duration_s), url: urls[a.storage_path] ?? null })) });
  } catch (e) {
    return fail(e);
  }
}

/** Register a song that the browser just uploaded with a one-time link. */
export async function POST(req: Request, ctx: RouteContext<"/api/clients/[id]/audio">) {
  try {
    const { id } = await ctx.params;
    const { path, name, duration_s, vibe } = await req.json();
    if (typeof path !== "string" || !path.startsWith(`${id}/audio/`) || path.includes("..")) return fail("Bad upload path.", 400);
    const { data: exists } = await db().storage.from(BUCKET).list(`${id}/audio`, { search: path.split("/").pop() });
    if (!exists?.length) return fail("Upload not found. Try again.", 400);
    const { data, error } = await db()
      .from("client_audio")
      .insert({ client_id: id, name: String(name || "Music").slice(0, 120), storage_path: path, duration_s: Number(duration_s) > 0 ? Number(duration_s) : null, vibe: vibe ? String(vibe).slice(0, 120) : null })
      .select("id,name,storage_path,duration_s")
      .single();
    if (error) throw error;
    const urls = await signPaths([data.storage_path]);
    return ok({ audio: { ...data, duration_s: data.duration_s == null ? null : Number(data.duration_s), url: urls[data.storage_path] ?? null } });
  } catch (e) {
    return fail(e);
  }
}

export async function DELETE(req: Request, ctx: RouteContext<"/api/clients/[id]/audio">) {
  try {
    const { id } = await ctx.params;
    const audioId = new URL(req.url).searchParams.get("audio_id");
    const { data } = await db().from("client_audio").select("storage_path").eq("client_id", id).eq("id", audioId ?? "").maybeSingle();
    if (!data) return fail("Not found", 404);
    await db().storage.from(BUCKET).remove([data.storage_path]);
    await db().from("client_audio").delete().eq("id", audioId!);
    return ok({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
