import { db } from "@/lib/supabase";
import { fail, ok } from "@/lib/http";
import { loadProfile } from "@/lib/brain";
import { writeIdeas } from "@/lib/ideas";

/** Suggest hooks + on-screen lines from the client's saved strategy. */
export async function POST(req: Request, ctx: RouteContext<"/api/clients/[id]/hooks">) {
  try {
    const { id } = await ctx.params;
    const { topic, pillar } = await req.json().catch(() => ({}));
    const { data: client, error } = await db().from("clients").select("*").eq("id", id).single();
    if (error) throw error;
    const profile = await loadProfile(id);
    const ideas = await writeIdeas(client, profile, { count: 5, topic: topic ? String(topic).slice(0, 300) : undefined, pillar: pillar ? String(pillar).slice(0, 80) : undefined, rotate: !pillar });
    return ok({ ideas });
  } catch (e) {
    return fail(e);
  }
}
