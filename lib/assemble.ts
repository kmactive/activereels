import "server-only";
import { db } from "./supabase";
import { embed, generateJSON, toPgVector } from "./gemini";
import { allocateSegments, splitSegment, MIN_SHOT } from "./timing";
import { brandContext, shotRange, type BrandProfile } from "./brand";
import { COLOR_PRESETS, DEFAULT_STYLE, FONTS, NEUTRAL_COLOR, normalize } from "./edit";
import type { Client, ColorAdjust, Shot, TextItem, TextStyle, Timeline, Transition } from "./types";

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
async function planShots(client: Client, texts: string[], profile: BrandProfile): Promise<Plan> {
  const who = client.person_name || profile.brand?.person || "the main person";
  const ed = profile.editing ?? {};
  const prefs = [
    ed.first_shot && `Opening shot preference: ${ed.first_shot}.`,
    ed.prefer_framing?.length && `They like: ${ed.prefer_framing.join(", ")}.`,
    ed.avoid?.length && `Never pick: ${ed.avoid.join(", ")}.`,
  ].filter(Boolean).join(" ");
  return generateJSON<Plan>({
    kind: "plan_shots",
    clientId: client.id,
    temperature: 0.5,
    schema: PLAN_SCHEMA,
    system: `You are a senior short-form video editor choosing B-roll from a client's footage library. Client: ${client.name}.\n${brandContext(profile, client.context)}`,
    prompt: `On-screen text for an Instagram Reel, one entry per beat:
${texts.map((t, i) => `${i + 1}. ${i === 0 ? "(HOOK) " : ""}${t}`).join("\n")}

For EACH beat (same order, same count: ${texts.length}), write three short visual search queries describing footage that would sit well behind that text:
- literal: the most direct visual for the words
- person: a shot featuring ${who} (face, expression, interacting with a patient or the camera) that fits the line's emotion
- detail: a close-up / hands / object / texture shot that fits the line
Describe only what a camera would see (people, actions, objects, setting, light), 6–16 words each.
Also pick 1–2 key words from that beat's text to highlight in the brand colour (copy them exactly as written).
The first beat is the hook: ${ed.first_shot ? `follow their opening preference (${ed.first_shot})` : `favour ${who}'s face so viewers trust who's talking`}.
${prefs}`,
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

/** The client's text style from their strategy, on top of the house default. */
export function styleFromProfile(p: BrandProfile): TextStyle {
  const t = p.text_style ?? {};
  const hex = (x?: string) => (x && /^#[0-9a-f]{6}$/i.test(x) ? x : undefined);
  const anims: TextStyle["animation"][] = ["fade-slide", "fade", "pop", "typewriter", "word", "none"];
  return {
    ...DEFAULT_STYLE,
    ...(t.font && (FONTS as readonly string[]).includes(t.font) ? { font: t.font } : {}),
    ...(t.case ? { case: t.case } : {}),
    ...(hex(t.color) ? { color: hex(t.color)! } : {}),
    ...(hex(t.highlight) ? { highlight: hex(t.highlight)! } : {}),
    ...(t.background ? { background: t.background } : {}),
    ...(typeof t.position === "number" ? { position: Math.min(85, Math.max(10, t.position)) } : {}),
    ...(anims.includes(t.animation as TextStyle["animation"]) ? { animation: t.animation as TextStyle["animation"] } : {}),
  };
}

/** Colour grade + transition the strategy asks for (by keyword). */
export function lookFromProfile(p: BrandProfile): { color: ColorAdjust; transition: Transition } {
  const look = (p.editing?.color_look ?? "").toLowerCase();
  const preset =
    /warm|golden|cozy/.test(look) ? "Warm glow" : /bright|clean|airy|white/.test(look) ? "Clean bright" : /soft|calm|muted|pastel/.test(look) ? "Soft calm" : /crisp|punch|vibrant|bold/.test(look) ? "Crisp" : /cool|blue/.test(look) ? "Cool" : /mono|black and white|b&w/.test(look) ? "Mono" : "Natural";
  const tr = (p.editing?.transitions ?? "").toLowerCase();
  const transition: Transition = /dissolve|cross/.test(tr) ? { type: "dissolve", dur: 0.4 } : /fade|smooth|soft/.test(tr) ? { type: "fade", dur: 0.3 } : /zoom/.test(tr) ? { type: "zoom", dur: 0.3 } : /flash/.test(tr) ? { type: "flash", dur: 0.2 } : { type: "cut", dur: 0 };
  return { color: { ...(COLOR_PRESETS.find((x) => x.name === preset)?.color ?? NEUTRAL_COLOR) }, transition };
}

const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3);

export async function assembleDrafts(client: Client, brief: { hook: string; lines: string[]; length_s: number; music: boolean }, profile: BrandProfile = {}) {
  const texts = [brief.hook, ...brief.lines].map((t) => t.trim()).filter(Boolean);
  const range = shotRange(profile);
  const segDur = allocateSegments(texts, brief.length_s, Math.min(MIN_SHOT, range.min + 0.5));
  const plan = await planShots(client, texts, profile);
  const look = lookFromProfile(profile);
  const style = styleFromProfile(profile);
  const prefer = (profile.editing?.prefer_framing ?? []).flatMap(words);
  const avoid = (profile.editing?.avoid ?? []).flatMap(words);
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
      for (const shotDur of splitSegment(segDur[si], range.max)) {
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
          // The client's own taste, from the Brand Brain.
          const desc = `${c.description} ${c.framing ?? ""} ${(c.tags ?? []).join(" ")}`.toLowerCase();
          if (prefer.some((w) => desc.includes(w))) { s += 0.04; why.push("matches their style"); }
          if (avoid.some((w) => desc.includes(w))) s -= 0.2;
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
            speed: 1,
            volume: 0,
            crop: { scale: 1, x: 50, y: 50 },
            motion: "none",
            color: { ...look.color },
            transition: shots.length ? look.transition : { type: "cut", dur: 0 },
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
    const timeline: Timeline = normalize({
      duration: brief.length_s,
      aspect: "9:16",
      music: brief.music,
      texts: textItems,
      shots,
      audio: [],
      style,
    });
    return { variant: variant.key, label: variant.label, timeline };
  });

  return drafts;
}

const round = (x: number) => Math.round(x * 100) / 100;
export { MIN_SHOT };
