import { db } from "@/lib/supabase";
import { getFolder, parseFolderId } from "@/lib/google";
import { fail, ok } from "@/lib/http";

export async function GET() {
  try {
    const { data: clients, error } = await db().from("clients").select("*").order("created_at");
    if (error) throw error;
    const stats = await Promise.all(
      (clients ?? []).map(async (c) => {
        const [{ count: clips }, { count: indexed }, { count: moments }] = await Promise.all([
          db().from("clips").select("id", { count: "exact", head: true }).eq("client_id", c.id),
          db().from("clips").select("id", { count: "exact", head: true }).eq("client_id", c.id).eq("status", "indexed"),
          db().from("moments").select("id", { count: "exact", head: true }).eq("client_id", c.id),
        ]);
        return { ...c, clip_count: clips ?? 0, indexed_count: indexed ?? 0, moment_count: moments ?? 0 };
      }),
    );
    return ok({ clients: stats });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const name = String(body.name || "").trim();
    const folderId = parseFolderId(String(body.folder || ""));
    const connectionId = body.connection_id ? String(body.connection_id) : null;
    if (!name) return fail("Give the client a name.", 400);
    if (!folderId) return fail("Pick the client's footage folder.", 400);
    await getFolder(folderId, connectionId); // confirms the connected account (or service account) can see it
    const { data, error } = await db()
      .from("clients")
      .insert({
        name,
        drive_folder_id: folderId,
        drive_folder_url: `https://drive.google.com/drive/folders/${folderId}`,
        google_connection_id: connectionId,
        person_name: String(body.person_name || "").trim() || null,
        context: String(body.context || "").trim() || null,
      })
      .select()
      .single();
    if (error) throw error;
    return ok({ client: data });
  } catch (e) {
    return fail(e, 400);
  }
}
