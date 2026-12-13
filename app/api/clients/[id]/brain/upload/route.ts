import { db, BUCKET } from "@/lib/supabase";
import { fail, ok } from "@/lib/http";

const KINDS: Record<string, "pdf" | "image" | "video" | "audio"> = {
  "application/pdf": "pdf",
  "image/png": "image",
  "image/jpeg": "image",
  "image/webp": "image",
  "image/heic": "image",
  "image/gif": "image",
  "video/mp4": "video",
  "video/quicktime": "video",
  "video/webm": "video",
  "audio/mpeg": "audio",
  "audio/mp4": "audio",
  "audio/x-m4a": "audio",
  "audio/wav": "audio",
  "audio/x-wav": "audio",
  "audio/aac": "audio",
};

/** Get a one-time upload address so big files go straight to storage (not through the server). */
export async function POST(req: Request, ctx: RouteContext<"/api/clients/[id]/brain/upload">) {
  try {
    const { id } = await ctx.params;
    const { name, type, size, purpose } = await req.json();
    const kind = KINDS[String(type)];
    if (!kind) return fail("That file type isn't supported. Use PDF, PNG/JPG screenshots, MP4/MOV videos, or MP3/M4A/WAV music.", 400);
    if (Number(size) > 50 * 1024 * 1024) return fail("Files can be up to 50 MB. For longer videos, trim to the part you like.", 400);
    const safe = String(name || "file").replace(/[^a-zA-Z0-9._-]+/g, "-").slice(-80);
    const folder = purpose === "music" ? "audio" : "brain";
    const path = `${id}/${folder}/${Date.now()}-${safe}`;
    const { data, error } = await db().storage.from(BUCKET).createSignedUploadUrl(path);
    if (error) throw error;
    let sourceId: string | null = null;
    if (purpose !== "music") {
      const { data: src, error: sErr } = await db()
        .from("brand_sources")
        .insert({ client_id: id, kind: kind === "audio" ? "audio" : kind, title: String(name || "Upload").slice(0, 200), storage_path: path, mime_type: type })
        .select("id")
        .single();
      if (sErr) throw sErr;
      sourceId = src.id;
    }
    return ok({ path, token: data.token, signedUrl: data.signedUrl, sourceId, kind });
  } catch (e) {
    return fail(e);
  }
}
