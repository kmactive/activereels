import "server-only";
import { db } from "./supabase";
import { generateJSON } from "./gemini";
import { brandContext, pickPillars, type BrandProfile } from "./brand";
import type { Client } from "./types";

export type Idea = { hook: string; lines: string[]; pillar: string; angle: string };

/** Write Reel ideas from the client's saved strategy: pillars, voice, hooks, CTA and rules. */
export async function writeIdeas(client: Client, profile: BrandProfile, opts: { count: number; topic?: string; pillar?: string; rotate?: boolean }): Promise<Idea[]> {
  const { data: recent } = await db().from("briefs").select("hook,pillar").eq("client_id", client.id).order("created_at", { ascending: false }).limit(30);
  const recentHooks = (recent ?? []).map((r) => r.hook as string);
  const pillars = opts.pillar
    ? Array(opts.count).fill(opts.pillar)
    : opts.rotate
      ? pickPillars(profile, opts.count, (recent ?? []).map((r) => r.pillar as string).filter(Boolean))
      : [];
  const maxWords = profile.hooks?.max_words || 9;
  const banned = profile.voice?.banned_words ?? [];
  const cta = profile.cta?.primary;

  const out = await generateJSON<{ ideas: Idea[] }>({
    kind: "write_ideas",
    clientId: client.id,
    temperature: 0.9,
    schema: {
      type: "OBJECT",
      properties: {
        ideas: {
          type: "ARRAY",
          items: {
            type: "OBJECT",
            properties: { hook: { type: "STRING" }, lines: { type: "ARRAY", items: { type: "STRING" } }, pillar: { type: "STRING" }, angle: { type: "STRING" } },
            required: ["hook", "lines", "pillar", "angle"],
          },
        },
      },
      required: ["ideas"],
    },
    system: `You are the content strategist for ${client.name}, writing on-screen text for Instagram Reels (B-roll with text on screen). Follow their strategy exactly; it was given by the client.

${brandContext(profile, client.context)}`,
    prompt: `Write ${opts.count} Reel idea${opts.count > 1 ? "s" : ""}${opts.topic ? ` about: ${opts.topic}` : ""}.
${pillars.length ? `Use these content pillars, in this order: ${pillars.map((p, i) => `${i + 1}. ${p}`).join(" ")}` : "Spread them across their content pillars."}
Each idea:
- hook: scroll-stopping, max ${maxWords} words, in one of their preferred hook styles/formulas.
- lines: 2–4 short on-screen lines (max 10 words each) that pay off the hook${cta ? `; the last line is their call to action, phrased like: "${cta}"` : ", ending with a soft call to follow or save"}.
- pillar: the pillar name used.
- angle: one sentence on why this will work for their audience.
Original wording in their voice. No hashtags, no emojis.${banned.length ? ` Never use these words: ${banned.join(", ")}.` : ""}${profile.compliance?.length ? ` Obey these rules: ${profile.compliance.join("; ")}.` : ""}
Don't repeat or closely echo these recent hooks: ${recentHooks.join(" | ") || "none"}.`,
  });
  const bad = banned.map((w) => w.toLowerCase()).filter(Boolean);
  return (out.ideas ?? [])
    .map((i, n) => ({ ...i, pillar: i.pillar || pillars[n] || "", lines: (i.lines ?? []).filter(Boolean).slice(0, 5) }))
    .filter((i) => i.hook && !bad.some((w) => `${i.hook} ${i.lines.join(" ")}`.toLowerCase().includes(w)))
    .slice(0, opts.count);
}
