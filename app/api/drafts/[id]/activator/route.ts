import { db, signPaths } from "@/lib/supabase";
import { fail, ok } from "@/lib/http";
import { embed, generateJSON, toPgVector } from "@/lib/gemini";
import { loadProfile } from "@/lib/brain";
import { brandContext } from "@/lib/brand";
import {
  COLOR_PRESETS, FONTS, addText, fitToDuration, moveShot, normalize, removeShot, setTextStyle, swapShot, updateShot, updateText, usedMomentIds,
} from "@/lib/edit";
import type { Motion, TextStyle, Timeline, Transition } from "@/lib/types";

export const maxDuration = 120;

type Op = {
  op: string;
  index?: number;
  to?: number;
  text?: string;
  query?: string;
  seconds?: number;
  at?: number;
  speed?: number;
  motion?: string;
  transition?: string;
  color_preset?: string;
  zoom?: number;
  volume?: number;
  font?: string;
  size?: number;
  color?: string;
  highlight_color?: string;
  position?: number;
  animation?: string;
  background?: string;
  case?: string;
  highlight?: string[];
};

const OPS = ["set_text", "add_text", "remove_text", "text_style", "all_text_style", "shot", "all_shots", "remove_shot", "move_shot", "replace_shot", "set_length"];
const MOTIONS = ["none", "zoom-in", "zoom-out", "pan-left", "pan-right"];
const TRANSITIONS = ["cut", "fade", "dissolve", "zoom", "slide-left", "slide-up", "flash", "blur"];

/** "Ask the Activator": plain-English edit requests turned into timeline changes. */
export async function POST(req: Request, ctx: RouteContext<"/api/drafts/[id]/activator">) {
  try {
    const { id } = await ctx.params;
    const body = await req.json();
    const instruction = String(body.instruction ?? "").trim().slice(0, 1000);
    if (!instruction) return fail("Tell the Activator what to change.", 400);
    const { data: draft, error } = await db().from("drafts").select("id,client_id").eq("id", id).single();
    if (error) throw error;
    let tl = normalize(body.timeline ?? {});
    const profile = await loadProfile(draft.client_id);

    const summary = {
      duration: tl.duration,
      style: tl.style,
      shots: tl.shots.map((s, i) => ({ index: i, start: s.start, end: s.end, footage: s.description, speed: s.speed, motion: s.motion, transition: s.transition.type, zoom: s.crop.scale, framing: s.framing })),
      texts: tl.texts.map((t, i) => ({ index: i, text: t.text, start: t.start, end: t.end, highlight: t.highlight })),
    };
    const S = { type: "STRING" };
    const N = { type: "NUMBER" };
    const plan = await generateJSON<{ reply: string; ops: Op[] }>({
      kind: "editor_activator",
      clientId: draft.client_id,
      temperature: 0.3,
      schema: {
        type: "OBJECT",
        properties: {
          reply: S,
          ops: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                op: { type: "STRING", enum: OPS },
                index: N, to: N, text: S, query: S, seconds: N, at: N, speed: N,
                motion: { type: "STRING", enum: MOTIONS },
                transition: { type: "STRING", enum: TRANSITIONS },
                color_preset: { type: "STRING", enum: COLOR_PRESETS.map((c) => c.name) },
                zoom: N, volume: N,
                font: { type: "STRING", enum: [...FONTS] },
                size: N, color: S, highlight_color: S, position: N,
                animation: { type: "STRING", enum: ["fade-slide", "fade", "pop", "typewriter", "word", "none"] },
                background: { type: "STRING", enum: ["pill", "shadow", "box", "outline", "none"] },
                case: { type: "STRING", enum: ["none", "upper"] },
                highlight: { type: "ARRAY", items: S },
              },
              required: ["op"],
            },
          },
        },
        required: ["reply", "ops"],
      },
      system: `You are the Activator, a pro short-form video editor inside a CapCut-style editor. Turn the user's request into a list of edit operations on the current Reel. Respect the client's strategy:
${brandContext(profile)}

Operations (indexes are 0-based):
- set_text {index, text, highlight?}: rewrite a caption (highlight = words to colour).
- add_text {at (seconds), text}; remove_text {index}
- text_style {index, ...style}: style for one caption. all_text_style {...style}: default style for every caption.
  style fields: font, size (4–14, default 6.4), color (#hex), highlight_color (#hex), position (% from top, 10–85), animation, background, case.
- shot {index, speed (0.25–4), motion, transition (how the clip enters), color_preset, zoom (1–3), volume (0–1)}
- all_shots {same fields as shot}: apply to every clip.
- remove_shot {index}; move_shot {index, to}
- replace_shot {index, query}: find different footage; query describes what the camera should see.
- set_length {seconds}: make the whole Reel this long.
Only change what was asked. Reply in one or two friendly sentences saying what you changed.`,
      prompt: `Current Reel:\n${JSON.stringify(summary)}\n\nRequest: ${instruction}`,
    });

    const notes: string[] = [];
    for (const o of (plan.ops ?? []).slice(0, 40)) {
      const i = Math.round(Number(o.index ?? -1));
      switch (o.op) {
        case "set_text": {
          const t = tl.texts[i];
          if (t && o.text) tl = updateText(tl, t.id, { text: o.text.slice(0, 240), ...(o.highlight ? { highlight: o.highlight.slice(0, 4) } : {}) });
          break;
        }
        case "add_text":
          if (o.text) tl = addText(tl, Number(o.at) || 0, o.text.slice(0, 240));
          break;
        case "remove_text":
          if (tl.texts[i]) tl = { ...tl, texts: tl.texts.filter((_, k) => k !== i) };
          break;
        case "text_style":
          if (tl.texts[i]) tl = setTextStyle(tl, tl.texts[i].id, styleOf(o));
          break;
        case "all_text_style":
          tl = { ...tl, style: { ...tl.style, ...styleOf(o) }, texts: tl.texts.map((t) => ({ ...t, style: t.style ? Object.fromEntries(Object.entries(t.style).filter(([k]) => !(k in styleOf(o)))) : undefined })) };
          break;
        case "shot":
          if (tl.shots[i]) tl = updateShot(tl, i, shotPatch(o, tl.shots[i]));
          break;
        case "all_shots":
          tl.shots.forEach((s, k) => { tl = updateShot(tl, k, shotPatch(o, s, k === 0)); });
          break;
        case "remove_shot":
          if (tl.shots[i] && tl.shots.length > 1) tl = removeShot(tl, i);
          break;
        case "move_shot":
          if (tl.shots[i]) tl = moveShot(tl, i, Math.round(Number(o.to) || 0));
          break;
        case "replace_shot":
          if (tl.shots[i] && o.query) {
            const found = await findFootage(draft.client_id, o.query, usedMomentIds(tl));
            if (found) tl = swapShot(tl, i, found);
            else notes.push(`Couldn't find footage for "${o.query}".`);
          }
          break;
        case "set_length":
          if (Number(o.seconds) >= 3 && Number(o.seconds) <= 180) tl = fitToDuration(tl, Number(o.seconds));
          break;
      }
    }
    tl = normalize(tl);
    // Re-sign media for the preview.
    const urls = await signPaths(tl.shots.flatMap((s) => [s.thumb_path, s.proxy_path]));
    for (const s of tl.shots) {
      s.thumb_url = s.thumb_path ? urls[s.thumb_path] ?? s.thumb_url : s.thumb_url;
      s.proxy_url = s.proxy_path ? urls[s.proxy_path] ?? s.proxy_url : s.proxy_url;
    }
    const audioUrls = Object.fromEntries(((body.timeline?.audio ?? []) as { id: string; url?: string }[]).map((a) => [a.id, a.url]));
    for (const a of tl.audio) a.url = audioUrls[a.id] ?? null;
    return ok({ reply: [plan.reply, ...notes].filter(Boolean).join(" "), timeline: tl, changes: (plan.ops ?? []).length });
  } catch (e) {
    return fail(e);
  }
}

function styleOf(o: Op): Partial<TextStyle> {
  const s: Partial<TextStyle> = {};
  const hex = (x?: string) => (x && /^#[0-9a-f]{6}$/i.test(x) ? x : undefined);
  if (o.font && (FONTS as readonly string[]).includes(o.font)) s.font = o.font;
  if (o.size) s.size = Math.min(14, Math.max(4, Number(o.size)));
  if (hex(o.color)) s.color = hex(o.color);
  if (hex(o.highlight_color)) s.highlight = hex(o.highlight_color);
  if (o.position != null) s.position = Math.min(85, Math.max(10, Number(o.position)));
  if (o.animation) s.animation = o.animation as TextStyle["animation"];
  if (o.background) s.background = o.background as TextStyle["background"];
  if (o.case) s.case = o.case as TextStyle["case"];
  return s;
}

function shotPatch(o: Op, s: Timeline["shots"][number], first = false) {
  const p: Partial<Timeline["shots"][number]> = {};
  if (o.speed) p.speed = Math.min(4, Math.max(0.25, Number(o.speed)));
  if (o.motion && MOTIONS.includes(o.motion)) p.motion = o.motion as Motion;
  if (o.transition && TRANSITIONS.includes(o.transition) && !first) p.transition = { type: o.transition as Transition["type"], dur: o.transition === "cut" ? 0 : o.transition === "flash" ? 0.2 : 0.35 };
  if (o.color_preset) {
    const c = COLOR_PRESETS.find((x) => x.name === o.color_preset);
    if (c) p.color = { ...c.color };
  }
  if (o.zoom) p.crop = { ...s.crop, scale: Math.min(3, Math.max(1, Number(o.zoom))) };
  if (o.volume != null) p.volume = Math.min(1, Math.max(0, Number(o.volume)));
  return p;
}

async function findFootage(clientId: string, query: string, exclude: string[]) {
  const [vec] = await embed([query], "RETRIEVAL_QUERY", clientId);
  const { data } = await db().rpc("match_moments", { p_client_id: clientId, p_embedding: toPgVector(vec), p_limit: 10, p_exclude: exclude, p_quality_only: true });
  const m = (data ?? [])[0];
  if (!m) return null;
  const { data: clip } = await db().from("clips").select("id,name,drive_file_id,proxy_path").eq("id", m.clip_id).single();
  return {
    id: m.id as string,
    clip_id: m.clip_id as string,
    clip_name: clip?.name,
    drive_file_id: clip?.drive_file_id,
    start_s: Number(m.start_s),
    end_s: Number(m.end_s),
    description: m.description as string,
    framing: m.framing as string | null,
    shows_person: !!m.shows_person,
    thumb_path: m.thumb_path as string | null,
    proxy_path: clip?.proxy_path ?? null,
  };
}
