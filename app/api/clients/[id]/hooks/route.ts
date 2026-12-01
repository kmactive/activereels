import { db } from "@/lib/supabase";
import { generateJSON } from "@/lib/gemini";
import { fail, ok } from "@/lib/http";

type Idea = { hook: string; lines: string[]; pillar: string };

/** Suggest hooks + on-screen lines in the client's voice. */
export async function POST(req: Request, ctx: RouteContext<"/api/clients/[id]/hooks">) {
  try {
    const { id } = await ctx.params;
    const { topic, pillar } = await req.json().catch(() => ({}));
    const { data: client, error } = await db().from("clients").select("*").eq("id", id).single();
    if (error) throw error;
    const { data: recent } = await db().from("briefs").select("hook").eq("client_id", id).order("created_at", { ascending: false }).limit(15);
    const out = await generateJSON<{ ideas: Idea[] }>({
      kind: "suggest_hooks",
      clientId: id,
      temperature: 0.95,
      schema: {
        type: "OBJECT",
        properties: {
          ideas: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: { hook: { type: "STRING" }, lines: { type: "ARRAY", items: { type: "STRING" } }, pillar: { type: "STRING" } },
              required: ["hook", "lines", "pillar"],
            },
          },
        },
        required: ["ideas"],
      },
      system: `You write on-screen text for Instagram Reels (B-roll with text on screen). Client: ${client.name}. ${client.context || ""}`,
      prompt: `Write 5 Reel ideas${topic ? ` about: ${topic}` : ""}${pillar ? ` (content pillar: ${pillar})` : ""}.
Each idea: a scroll-stopping hook (max 9 words; contrarian, insider-truth, or longevity angles work best) and 2–4 short on-screen lines (max 10 words each) that pay it off, ending with a soft call to follow or save.
Write original wording in the client's own voice: warm, expert, never preachy. No hashtags, no emojis. Don't repeat these recent hooks: ${(recent ?? []).map((r) => r.hook).join(" | ") || "none"}.`,
    });
    return ok(out);
  } catch (e) {
    return fail(e);
  }
}
