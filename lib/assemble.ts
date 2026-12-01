import "server-only";
import { db } from "./supabase";
import { embed, generateJSON, toPgVector } from "./gemini";
import { allocateSegments, splitSegment, MIN_SHOT } from "./timing";
import { DEFAULT_STYLE, type Client, type Shot, type TextItem, type Timeline } from "./types";

type Candidate = {
  id: string;
  clip_id: string;
  start_s: number;
  end_s: number;
  description: string;
  framing: string | null;
  tags: string[];
  shows_person: boolean;
  quality_ok: boolean;
  score: number | null;
  thumb_path: string | null;
  similarity: number;
};

type Plan = {
  segments: { literal: string; person: string; detail: string; highlight: string[] }[];
};

export const VARIANTS = [
  { key: "A", label: "Best match", lens: "literal" as const },
  { key: "B", label: "Face-forward", lens: "person" as const },
  { key: "C", label: "Details & close-ups", lens: "detail" as const },
];

const PLAN_SCHEMA = {
  type: "OBJECT",
  properties: {
    segments: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          literal: { type: "STRING" },
          person: { type: "STRING" },
          detail: { type: "STRING" },
          highlight: { type: "ARRAY", items: { type: "STRING" } },
        },
        required: ["literal", "person", "detail", "highlight"],
      },
    },
  },
  required: ["segments"],
};

/** Ask Gemini what each line should *look* like, three ways, and which words to highlight. */
async function planShots(client: Client, texts: string[]): Promise<Plan> {
  const who = client.person_name || "the main person";
  return generateJSON<Plan>({
    kind: "plan_shots",
    clientId: client.id,
    temperature: 0.5,
    schema: PLAN_SCHEMA,
    system: `You are a senior short-form video editor choosing B-roll from a client's footage library. Client: ${client.name}. ${client.context || ""}`,
    prompt: `On-screen text for an Instagram Reel, one entry per beat:
${texts.map((t, i) => `${i + 1}. ${i === 0 ? "(HOOK) " : ""}${t}`).join("\n")}

For EACH beat (same order, same count: ${texts.length}), write three short visual search queries describing footage that would sit well behind that text:
- literal: the most direct visual for the words
- person: a shot featuring ${who} (face, expression, interacting with a patient or the camera) that fits the line's emotion
- detail: a close-up / hands / object / texture shot that fits the line
Describe only what a camera would see (people, actions, objects, setting, light), 6–16 words each.
Also pick 1–2 key words from that beat's text to highlight in the brand colour (copy them exactly as written).
The first beat is the hook: favour ${who}'s face so viewers trust who's talking.`,
  });
}

async function recentlyUsedMomentIds(clientId: string): Promise<string[]> {
  const { data } = await db()
    .from("exports")
    .select("moment_ids")
    .eq("client_id", clientId)
    .order("created_at", { ascending: false })
    .limit(5);
  return [...new Set((data ?? []).flatMap((r) => r.moment_ids as string[]))];
}

async function search(clientId: string, vector: number[], exclude: string[]): Promise<Candidate[]> {
  const { data, error } = await db().rpc("match_moments", {
    p_client_id: clientId,
    p_embedding: toPgVector(vector),
    p_limit: 40,
    p_min_duration: 1.5,
    p_exclude: exclude,
    p_quality_only: true,
  });
  if (error) throw error;
  return (data ?? []).map((r: Candidate) => ({ ...r, start_s: Number(r.start_s), end_s: Number(r.end_s), score: r.score == null ? null : Number(r.score) }));
}

export async function assembleDrafts(client: Client, brief: { hook: string; lines: string[]; length_s: number; music: boolean }) {
  const texts = [brief.hook, ...brief.lines].map((t) => t.trim()).filter(Boolean);
  const segDur = allocateSegments(texts, brief.length_s);
  const plan = await planShots(client, texts);
  const segs = texts.map((t, i) => plan.segments[i] ?? { literal: t, person: t, detail: t, highlight: [] });

  const queries = segs.flatMap((s) => [s.literal, s.person, s.detail]);
  const vectors = await embed(queries, "RETRIEVAL_QUERY", client.id);
  const exclude = await recentlyUsedMomentIds(client.id);
  const results = await Promise.all(vectors.map((v) => search(client.id, v, exclude)));
  // results[seg*3 + lens]

  const clipIds = [...new Set(results.flat().map((c) => c.clip_id))];
  const { data: clipRows } = clipIds.length
    ? await db().from("clips").select("id,name,drive_file_id,proxy_path").in("id", clipIds)
    : { data: [] as { id: string; name: string; drive_file_id: string; proxy_path: string | null }[] };
  const clipMap = new Map((clipRows ?? []).map((c) => [c.id, c]));

  // Build text track.
  const textItems: TextItem[] = [];
  let t = 0;
  texts.forEach((text, i) => {
    textItems.push({ id: `t${i}`, text, start: round(t), end: round(t + segDur[i]), highlight: (segs[i].highlight || []).slice(0, 2) });
    t += segDur[i];
  });

  const usedByPosition = new Map<number, Set<string>>(); // diversity across variants
  const drafts = VARIANTS.map((variant) => {
    const used = new Set<string>();
    const shots: Shot[] = [];
    let pos = 0;
    let cursor = 0;
    texts.forEach((_, si) => {
      const lensIdx = ["literal", "person", "detail"].indexOf(variant.lens);
      // Merge: this variant's lens first, then the other two as backup.
      const pool = new Map<string, Candidate & { lensBonus: number }>();
      [lensIdx, 0, 1, 2].forEach((li, order) => {
        for (const c of results[si * 3 + li] ?? []) {
          if (!pool.has(c.id)) pool.set(c.id, { ...c, lensBonus: order === 0 ? 0.04 : 0 });
        }
      });
      for (const shotDur of splitSegment(segDur[si])) {
        const isFirst = shots.length === 0;
        const prev = shots[shots.length - 1];
        const taken = usedByPosition.get(pos) ?? new Set<string>();
        let best: { c: Candidate; s: number; why: string } | null = null;
        for (const c of pool.values()) {
          if (used.has(c.id)) continue;
          const len = c.end_s - c.start_s;
          let s = c.similarity + c.lensBonus + ((c.score ?? 5) - 5) * 0.012;
          const why: string[] = [`${Math.round(c.similarity * 100)}% match`];
          if (len < shotDur) s -= 0.15 + (shotDur - len) * 0.05; // too short to cover the line
          if (isFirst && c.shows_person) { s += 0.15; why.push(`${client.person_name || "client"} on screen for the hook`); }
          if (variant.lens === "person" && c.shows_person) s += 0.06;
          if (variant.lens === "person" && c.framing === "face") s += 0.04;
          if (variant.lens === "detail" && c.framing === "close-up") { s += 0.07; why.push("close-up"); }
          if (prev && prev.clip_id === c.clip_id) s -= 0.08; // avoid back-to-back from the same take
          if (taken.has(c.id)) s -= 0.06; // keep the three drafts different
          if (!best || s > best.s) best = { c, s, why: why.join(" · ") };
        }
        if (best) {
          const c = best.c;
          used.add(c.id);
          taken.add(c.id);
          usedByPosition.set(pos, taken);
          const len = c.end_s - c.start_s;
          const dur = shotDur;
          const inS = len > dur ? c.start_s + (len - dur) / 2 : c.start_s; // centre the action
          const clip = clipMap.get(c.clip_id);
          shots.push({
            id: `s${pos}`,
            moment_id: c.id,
            clip_id: c.clip_id,
            clip_name: clip?.name ?? "",
            drive_file_id: clip?.drive_file_id ?? "",
            in_s: round(inS),
            out_s: round(inS + dur),
            start: round(cursor),
            end: round(cursor + dur),
            description: c.description,
            framing: c.framing,
            shows_person: c.shows_person,
            thumb_path: c.thumb_path,
            proxy_path: clip?.proxy_path ?? null,
            why: best.why,
          });
        }
        cursor += shotDur;
        pos++;
      }
    });
    const timeline: Timeline = {
      duration: brief.length_s,
      aspect: "9:16",
      music: brief.music,
      texts: textItems,
      shots,
      style: DEFAULT_STYLE,
    };
    return { variant: variant.key, label: variant.label, timeline };
  });

  return drafts;
}

const round = (x: number) => Math.round(x * 100) / 100;
export { MIN_SHOT };
