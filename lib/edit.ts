// Pure timeline editing helpers (no server deps) so the editor and the API share them and they can be unit-tested.
import type { Shot, TextItem, TextStyle, Timeline } from "./types";

export const DEFAULT_STYLE: TextStyle = {
  font: "Inter",
  size: 6.4,
  color: "#ffffff",
  highlight: "#2ef2d6",
  background: "pill",
  position: 30,
  animation: "fade-slide",
};


const round = (x: number) => Math.round(x * 100) / 100;
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** A moment that can replace a shot. */
export type SwapSource = {
  id: string;
  clip_id: string;
  clip_name?: string | null;
  start_s: number;
  end_s: number;
  description: string;
  framing: string | null;
  shows_person: boolean;
  thumb_path?: string | null;
  thumb_url?: string | null;
  proxy_url?: string | null;
};

export const shotLength = (s: Pick<Shot, "start" | "end">) => round(s.end - s.start);

/** Replace the footage behind one shot, keeping its place and length on the timeline. Centres the action in the moment. */
export function swapShot(timeline: Timeline, index: number, m: SwapSource): Timeline {
  const old = timeline.shots[index];
  if (!old) return timeline;
  const dur = shotLength(old);
  const len = m.end_s - m.start_s;
  const inS = len > dur ? m.start_s + (len - dur) / 2 : m.start_s;
  const shot: Shot = {
    ...old,
    moment_id: m.id,
    clip_id: m.clip_id,
    clip_name: m.clip_name ?? "",
    in_s: round(inS),
    out_s: round(inS + dur),
    description: m.description,
    framing: m.framing,
    shows_person: m.shows_person,
    thumb_path: m.thumb_path ?? null,
    thumb_url: m.thumb_url ?? null,
    proxy_url: m.proxy_url ?? null,
    why: "Swapped in the editor",
  };
  const shots = timeline.shots.slice();
  shots[index] = shot;
  return { ...timeline, shots };
}

/** Slide which part of the source clip a shot uses, without changing its length. */
export function nudgeShot(timeline: Timeline, index: number, delta: number, clipDuration?: number | null): Timeline {
  const s = timeline.shots[index];
  if (!s) return timeline;
  const dur = shotLength(s);
  const max = clipDuration && clipDuration > dur ? clipDuration - dur : Math.max(s.in_s + delta, 0);
  const inS = round(clamp(s.in_s + delta, 0, max));
  const shots = timeline.shots.slice();
  shots[index] = { ...s, in_s: inS, out_s: round(inS + dur) };
  return { ...timeline, shots };
}

export function setText(timeline: Timeline, index: number, text: string): Timeline {
  const texts = timeline.texts.slice();
  const item = texts[index];
  if (!item) return timeline;
  const words = new Set(text.toLowerCase().split(/\s+/).map(cleanWord).filter(Boolean));
  texts[index] = { ...item, text, highlight: item.highlight.filter((h) => words.has(cleanWord(h))) };
  return { ...timeline, texts };
}

export function toggleHighlight(timeline: Timeline, index: number, word: string): Timeline {
  const texts = timeline.texts.slice();
  const item = texts[index];
  const w = cleanWord(word);
  if (!item || !w) return timeline;
  const has = item.highlight.some((h) => cleanWord(h) === w);
  const highlight = has ? item.highlight.filter((h) => cleanWord(h) !== w) : [...item.highlight, word.replace(/[^\p{L}\p{N}']/gu, "")].slice(-3);
  texts[index] = { ...item, highlight };
  return { ...timeline, texts };
}

export const cleanWord = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}']/gu, "");

const HEX = /^#[0-9a-fA-F]{6}$/;

export function sanitizeStyle(input: Partial<TextStyle> | undefined): TextStyle {
  const s = { ...DEFAULT_STYLE, ...(input || {}) };
  return {
    font: typeof s.font === "string" && s.font.length < 40 ? s.font : DEFAULT_STYLE.font,
    size: clamp(Number(s.size) || DEFAULT_STYLE.size, 4, 10),
    color: HEX.test(String(s.color)) ? String(s.color) : DEFAULT_STYLE.color,
    highlight: HEX.test(String(s.highlight)) ? String(s.highlight) : DEFAULT_STYLE.highlight,
    background: s.background === "shadow" ? "shadow" : "pill",
    position: clamp(Number(s.position) || DEFAULT_STYLE.position, 8, 80),
    animation: s.animation === "fade" || s.animation === "none" ? s.animation : "fade-slide",
  };
}

/**
 * Merge an edited timeline from the browser onto the saved one.
 * Only text wording, highlights, style and which footage each shot uses can change.
 * Timing, shot count and text count always come from the saved version.
 */
export function mergeEdit(saved: Timeline, edited: Timeline): { timeline: Timeline; momentIds: string[] } {
  if (!edited || !Array.isArray(edited.shots) || !Array.isArray(edited.texts)) throw new Error("Invalid timeline");
  if (edited.shots.length !== saved.shots.length || edited.texts.length !== saved.texts.length) throw new Error("Shot or text count changed");
  const texts: TextItem[] = saved.texts.map((t, i) => {
    const e = edited.texts[i];
    const text = String(e?.text ?? t.text).replace(/\s+/g, " ").trim().slice(0, 160) || t.text;
    const words = new Set(text.split(/\s+/).map(cleanWord));
    const highlight = (Array.isArray(e?.highlight) ? e.highlight : t.highlight)
      .map((h) => String(h).slice(0, 40))
      .filter((h) => words.has(cleanWord(h)))
      .slice(0, 3);
    return { ...t, text, highlight };
  });
  const shots: Shot[] = saved.shots.map((s, i) => {
    const e = edited.shots[i];
    const dur = shotLength(s);
    const inS = Math.max(0, round(Number(e?.in_s)));
    if (!e || !Number.isFinite(inS)) return s;
    return {
      ...s,
      moment_id: String(e.moment_id),
      clip_id: String(e.clip_id),
      in_s: inS,
      out_s: round(inS + dur),
      description: String(e.description ?? "").slice(0, 400),
      framing: e.framing == null ? null : String(e.framing).slice(0, 40),
      shows_person: !!e.shows_person,
      why: String(e.why ?? s.why).slice(0, 120),
      thumb_url: undefined,
      proxy_url: undefined,
    };
  });
  return {
    timeline: { ...saved, texts, shots, style: sanitizeStyle(edited.style) },
    momentIds: [...new Set(shots.map((s) => s.moment_id))],
  };
}
