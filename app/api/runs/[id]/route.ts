import { db } from "@/lib/supabase";
import { fail, ok } from "@/lib/http";
import { runWithEta } from "@/lib/runs";

export const maxDuration = 300;

export async function GET(_req: Request, ctx: RouteContext<"/api/runs/[id]">) {
  try {
    const { id } = await ctx.params;
    const { data, error } = await db().from("index_runs").select("*").eq("id", id).single();
    if (error) throw error;
    return ok({ run: await runWithEta(data) });
  } catch (e) {
    return fail(e);
  }
}
