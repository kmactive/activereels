import { listFolders, getFolder } from "@/lib/google";
import { fail, ok } from "@/lib/http";

/** Browse a connected account's Drive folders for the folder picker. */
export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const connection = url.searchParams.get("connection");
    if (!connection) return fail("Pick a Google account first.", 400);
    const parent = url.searchParams.get("parent") || undefined;
    const q = (url.searchParams.get("q") || "").trim().slice(0, 80) || undefined;
    const shared = url.searchParams.get("shared") === "1";
    const [folders, current] = await Promise.all([
      listFolders(connection, { parent, q, shared }),
      parent && parent !== "root" ? getFolder(parent, connection) : Promise.resolve(null),
    ]);
    return ok({ folders, current });
  } catch (e) {
    return fail(e, 400);
  }
}
