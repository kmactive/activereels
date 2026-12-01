import { db } from "@/lib/supabase";
import { fail, ok } from "@/lib/http";
import { runWithEta } from "@/lib/runs";

export const maxDuration = 300;

// Safety net: restarts any indexing run whose worker went quiet, even if nobody has the app open.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return fail("Unauthorized", 401);
  try {
    const { data: runs } = await db().from("index_runs").select("*").eq("status", "running");
    for (const r of runs ?? []) await runWithEta(r);
    return ok({ checked: runs?.length ?? 0 });
  } catch (e) {
    return fail(e);
  }
}
