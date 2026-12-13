import { db } from "@/lib/supabase";
import { fail, ok } from "@/lib/http";
import { runWithEta } from "@/lib/runs";
import { clipQuota } from "@/lib/quota";

export async function GET(_req: Request, ctx: RouteContext<"/api/clients/[id]">) {
  try {
    const { id } = await ctx.params;
    const { data: client, error } = await db().from("clients").select("*").eq("id", id).single();
    if (error) throw error;
    const { data: run } = await db()
      .from("index_runs")
      .select("*")
      .eq("client_id", id)
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const { data: costRows } = await db().from("ai_calls").select("cost_usd").eq("client_id", id);
    const totalCost = (costRows ?? []).reduce((s, r) => s + Number(r.cost_usd), 0);
    return ok({ client, run: run ? await runWithEta(run) : null, totalCost, quota: await clipQuota() });
  } catch (e) {
    return fail(e);
  }
}

export async function PATCH(req: Request, ctx: RouteContext<"/api/clients/[id]">) {
  try {
    const { id } = await ctx.params;
    const body = await req.json();
    const patch: Record<string, unknown> = {};
    for (const k of ["name", "person_name", "context"]) if (k in body) patch[k] = body[k];
    const { data, error } = await db().from("clients").update(patch).eq("id", id).select().single();
    if (error) throw error;
    return ok({ client: data });
  } catch (e) {
    return fail(e);
  }
}
