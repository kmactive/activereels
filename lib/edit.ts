// Pure timeline editing helpers (no server deps): shared by the editor, the AI "Activator" and the save API.
// The main video track is magnetic (like CapCut): clips sit back-to-back and their timeline position comes
// from order + in/out + speed. Text and audio items float freely on their own tracks.
import type { AudioItem, ColorAdjust, Shot, TextItem, TextStyle, Timeline, Transition } from "./types";

export const FONTS = ["Inter", "Montserrat", "Poppins", "DM Sans", "Bebas Neue", "Playfair Display", "DM Serif Display", "Caveat"] as const;

export const DEFAULT_STYLE: TextStyle = {
  font: "Inter",
  size: 6.4,
  weight: 800,
  color: "#ffffff",
  highlight: "#2ef2d6",
  background: "pill",
  bgColor: "#000000",
  bgOpacity: 0.45,
  position: 30,
  x: 50,
  align: "center",
  animation: "fade-slide",
  case: "none",
};

export const NEUTRAL_COLOR: ColorAdjust = { brightness: 0, contrast: 0, saturation: 0, warmth: 0 };
export const CUT: Transition = { type: "cut", dur: 0 };
export const MIN_CLIP = 0.3;
export const MIN_TEXT = 0.4;
export const MAX_DURATION = 180;

export const round = (x: number) => Math.round(x * 100) / 100;
export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const num = (x: unknown, d: number) => (Number.isFinite(Number(x)) ? Number(x) : d);
const HEX = /^#[0-9a-fA-F]{6}$/;
let seq = 0;
export const newId = (p: string) => `${p}${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

/** How long a shot lasts on the timeline. */
export const shotDuration = (s: Pick<Shot, "in_s" | "out_s" | "speed">) => round((s.out_s - s.in_s) / (s.speed || 1));
export const shotLength = (s: Pick<Shot, "start" | "end">) => round(s.end - s.start);

/** Recompute shot positions and total duration. Always call after changing the video track. */
export function layout(tl: Timeline): Timeline {
  let t = 0;
  const shots = tl.shots.map((s) => {
    const d = shotDuration(s);
    const out = { ...s, start: round(t), end: round(t + d) };
    t += d;
    return out;
  });
  const duration = round(t);
  const texts = tl.texts
    .map((x) => ({ ...x, start: round(clamp(x.start, 0, Math.max(0, duration - MIN_TEXT))), end: round(clamp(x.end, 0, duration)) }))
    .filter((x) => x.end - x.start >= MIN_TEXT - 0.001)
    .sort((a, b) => a.start - b.start);
  const audio = tl.audio.filter((a) => a.start < duration);
  return { ...tl, shots, texts, audio, duration };
}

/** Bring any saved timeline (including the first version) up to the current shape. */
export function normalize(input: Partial<Timeline> & { shots?: Partial<Shot>[] }): Timeline {
  const shots: Shot[] = (input.shots ?? []).map((s, i) => {
    const in_s = round(Math.max(0, num(s.in_s, 0)));
    const out_s = round(Math.max(in_s + MIN_CLIP, num(s.out_s, in_s + num((s.end ?? 0) - (s.start ?? 0), 3))));
    return {
      id: s.id || `s${i}`,
      moment_id: s.moment_id ?? null,
      clip_id: String(s.clip_id ?? ""),
      clip_name: s.clip_name ?? "",
      drive_file_id: s.drive_file_id ?? "",
      in_s,
      out_s,
      start: 0,
      end: 0,
      speed: clamp(num(s.speed, 1), 0.25, 4),
      volume: clamp(num(s.volume, 0), 0, 1),
      crop: { scale: clamp(num(s.crop?.scale, 1), 1, 3), x: clamp(num(s.crop?.x, 50), 0, 100), y: clamp(num(s.crop?.y, 50), 0, 100) },
      motion: (["zoom-in", "zoom-out", "pan-left", "pan-right"] as const).includes(s.motion as never) ? (s.motion as Shot["motion"]) : "none",
      color: {
        brightness: clamp(num(s.color?.brightness, 0), -100, 100),
        contrast: clamp(num(s.color?.contrast, 0), -100, 100),
        saturation: clamp(num(s.color?.saturation, 0), -100, 100),
        warmth: clamp(num(s.color?.warmth, 0), -100, 100),
      },
      transition: sanitizeTransition(s.transition),
      description: String(s.description ?? "").slice(0, 400),
      framing: s.framing ?? null,
      shows_person: !!s.shows_person,
      thumb_path: s.thumb_path ?? null,
      proxy_path: s.proxy_path ?? null,
      why: String(s.why ?? "").slice(0, 160),
      thumb_url: s.thumb_url,
      proxy_url: s.proxy_url,
    };
  });
  const texts: TextItem[] = (input.texts ?? []).map((t, i) => ({
    id: t.id || `t${i}`,
    text: String(t.text ?? "").slice(0, 240),
    start: round(Math.max(0, num(t.start, 0))),
    end: round(Math.max(num(t.start, 0) + MIN_TEXT, num(t.end, num(t.start, 0) + 2))),
    highlight: Array.isArray(t.highlight) ? t.highlight.map((h) => String(h).slice(0, 40)).slice(0, 6) : [],
    style: t.style ? partialStyle(t.style) : undefined,
  }));
  const audio: AudioItem[] = (input.audio ?? []).map((a, i) => ({
    id: a.id || `a${i}`,
    audio_id: String(a.audio_id ?? ""),
    name: String(a.name ?? "Music").slice(0, 120),
    storage_path: String(a.storage_path ?? ""),
    start: round(Math.max(0, num(a.start, 0))),
    in_s: round(Math.max(0, num(a.in_s, 0))),
    out_s: round(Math.max(num(a.in_s, 0) + 0.5, num(a.out_s, 600))),
    volume: clamp(num(a.volume, 0.6), 0, 1),
    fade_in: clamp(num(a.fade_in, 0.5), 0, 10),
    fade_out: clamp(num(a.fade_out, 1.5), 0, 10),
    url: a.url,
  }));
  return layout({
    version: 2,
    duration: 0,
    aspect: "9:16",
    music: input.music !== false,
    texts,
    shots,
    audio,
    style: sanitizeStyle(input.style),
    bg: HEX.test(String(input.bg)) ? String(input.bg) : "#000000",
  });
}

function sanitizeTransition(t: unknown): Transition {
  const types: Transition["type"][] = ["cut", "fade", "dissolve", "zoom", "slide-left", "slide-up", "flash", "blur"];
  const x = (t ?? {}) as Partial<Transition>;
  const type = types.includes(x.type as Transition["type"]) ? (x.type as Transition["type"]) : "cut";
  return { type, dur: type === "cut" ? 0 : clamp(num(x.dur, 0.4), 0.1, 2) };
}

export function sanitizeStyle(input: Partial<TextStyle> | undefined): TextStyle {
  return { ...DEFAULT_STYLE, ...partialStyle(input ?? {}) };
}

/** Keep only valid style keys (for per-caption overrides). */
export function partialStyle(s: Partial<TextStyle>): Partial<TextStyle> {
  const o: Partial<TextStyle> = {};
  if (typeof s.font === "string" && (FONTS as readonly string[]).includes(s.font)) o.font = s.font;
  if (s.size != null) o.size = clamp(num(s.size, DEFAULT_STYLE.size), 3, 14);
  if (s.weight != null) o.weight = clamp(Math.round(num(s.weight, 800) / 100) * 100, 300, 900);
  if (HEX.test(String(s.color))) o.color = String(s.color);
  if (HEX.test(String(s.highlight))) o.highlight = String(s.highlight);
  if (HEX.test(String(s.bgColor))) o.bgColor = String(s.bgColor);
  if (s.bgOpacity != null) o.bgOpacity = clamp(num(s.bgOpacity, 0.45), 0, 1);
  if (["pill", "shadow", "box", "outline", "none"].includes(String(s.background))) o.background = s.background;
  if (s.position != null) o.position = clamp(num(s.position, 30), 3, 95);
  if (s.x != null) o.x = clamp(num(s.x, 50), 5, 95);
  if (["left", "center", "right"].includes(String(s.align))) o.align = s.align;
  if (["fade-slide", "fade", "pop", "typewriter", "word", "none"].includes(String(s.animation))) o.animation = s.animation;
  if (s.case === "upper" || s.case === "none") o.case = s.case;
  return o;
}

export const styleFor = (tl: Timeline, t: TextItem): TextStyle => ({ ...tl.style, ...(t.style ?? {}) });

// ---------- video track ----------
const withShots = (tl: Timeline, shots: Shot[]) => layout({ ...tl, shots });

export function updateShot(tl: Timeline, i: number, patch: Partial<Shot>): Timeline {
  if (!tl.shots[i]) return tl;
  const shots = tl.shots.slice();
  shots[i] = { ...shots[i], ...patch };
  return withShots(tl, shots);
}

/** Drag a clip edge. `edge` "start" moves the in-point, "end" the out-point. `delta` is in timeline seconds. */
export function trimShot(tl: Timeline, i: number, edge: "start" | "end", delta: number, clipDuration?: number | null): Timeline {
  const s = tl.shots[i];
  if (!s) return tl;
  const d = delta * s.speed;
  const maxOut = clipDuration ?? Infinity;
  if (edge === "start") {
    const in_s = round(clamp(s.in_s + d, 0, s.out_s - MIN_CLIP * s.speed));
    return updateShot(tl, i, { in_s });
  }
  const out_s = round(clamp(s.out_s + d, s.in_s + MIN_CLIP * s.speed, maxOut));
  return updateShot(tl, i, { out_s });
}

/** Slide which part of the source a clip uses, keeping its length. */
export function slipShot(tl: Timeline, i: number, delta: number, clipDuration?: number | null): Timeline {
  const s = tl.shots[i];
  if (!s) return tl;
  const len = s.out_s - s.in_s;
  const max = clipDuration != null ? Math.max(0, clipDuration - len) : Infinity;
  const in_s = round(clamp(s.in_s + delta, 0, max));
  return updateShot(tl, i, { in_s, out_s: round(in_s + len) });
}

/** Split the clip under timeline time `t` into two. */
export function splitAt(tl: Timeline, t: number): Timeline {
  const i = tl.shots.findIndex((s) => t > s.start + MIN_CLIP && t < s.end - MIN_CLIP);
  if (i < 0) return tl;
  const s = tl.shots[i];
  const cut = round(s.in_s + (t - s.start) * s.speed);
  const a: Shot = { ...s, out_s: cut };
  const b: Shot = { ...s, id: newId("s"), in_s: cut, transition: CUT };
  const shots = tl.shots.slice();
  shots.splice(i, 1, a, b);
  return withShots(tl, shots);
}

export function moveShot(tl: Timeline, from: number, to: number): Timeline {
  if (from === to || !tl.shots[from]) return tl;
  const shots = tl.shots.slice();
  const [x] = shots.splice(from, 1);
  shots.splice(clamp(to, 0, shots.length), 0, x);
  return withShots(tl, shots);
}

export function removeShot(tl: Timeline, i: number): Timeline {
  if (tl.shots.length <= 1) return tl;
  return withShots(tl, tl.shots.filter((_, j) => j !== i));
}

export function duplicateShot(tl: Timeline, i: number): Timeline {
  const s = tl.shots[i];
  if (!s) return tl;
  const shots = tl.shots.slice();
  shots.splice(i + 1, 0, { ...s, id: newId("s") });
  return withShots(tl, shots);
}

export function insertShot(tl: Timeline, at: number, shot: Shot): Timeline {
  const shots = tl.shots.slice();
  shots.splice(clamp(at, 0, shots.length), 0, shot);
  return withShots(tl, shots);
}

/** A moment or library clip range that can become / replace a shot. */
export type SwapSource = {
  id: string | null; // moment id, or null for a raw clip range
  clip_id: string;
  clip_name?: string | null;
  drive_file_id?: string | null;
  start_s: number;
  end_s: number;
  description: string;
  framing: string | null;
  shows_person: boolean;
  thumb_path?: string | null;
  proxy_path?: string | null;
  thumb_url?: string | null;
  proxy_url?: string | null;
};

/** Replace the footage behind a shot, keeping its length on the timeline; centres the action. */
export function swapShot(tl: Timeline, i: number, m: SwapSource): Timeline {
  const old = tl.shots[i];
  if (!old) return tl;
  const need = (old.out_s - old.in_s);
  const len = m.end_s - m.start_s;
  const in_s = len > need ? m.start_s + (len - need) / 2 : m.start_s;
  const out_s = len > need ? in_s + need : m.end_s;
  return updateShot(tl, i, {
    moment_id: m.id,
    clip_id: m.clip_id,
    clip_name: m.clip_name ?? "",
    drive_file_id: m.drive_file_id ?? old.drive_file_id,
    in_s: round(in_s),
    out_s: round(Math.max(out_s, in_s + MIN_CLIP)),
    description: m.description,
    framing: m.framing,
    shows_person: m.shows_person,
    thumb_path: m.thumb_path ?? null,
    proxy_path: m.proxy_path ?? old.proxy_path,
    thumb_url: m.thumb_url ?? null,
    proxy_url: m.proxy_url ?? null,
    why: "Picked in the editor",
  });
}

export function shotFromSource(m: SwapSource, length = 3): Shot {
  const len = m.end_s - m.start_s;
  const in_s = len > length ? m.start_s + (len - length) / 2 : m.start_s;
  return {
    id: newId("s"),
    moment_id: m.id,
    clip_id: m.clip_id,
    clip_name: m.clip_name ?? "",
    drive_file_id: m.drive_file_id ?? "",
    in_s: round(in_s),
    out_s: round(Math.min(m.end_s, in_s + length)),
    start: 0,
    end: 0,
    speed: 1,
    volume: 0,
    crop: { scale: 1, x: 50, y: 50 },
    motion: "none",
    color: { ...NEUTRAL_COLOR },
    transition: CUT,
    description: m.description,
    framing: m.framing,
    shows_person: m.shows_person,
    thumb_path: m.thumb_path ?? null,
    proxy_path: m.proxy_path ?? null,
    why: "Added in the editor",
    thumb_url: m.thumb_url ?? null,
    proxy_url: m.proxy_url ?? null,
  };
}

/** Set the total length by stretching/shrinking every clip proportionally (keeps cuts on the beat of the text). */
export function fitToDuration(tl: Timeline, target: number, clipDurations: Record<string, number | null> = {}): Timeline {
  const cur = tl.duration || 1;
  const k = target / cur;
  const shots = tl.shots.map((s) => {
    const len = (s.out_s - s.in_s) * k;
    const max = clipDurations[s.clip_id] ?? Infinity;
    let in_s = s.in_s;
    let out_s = s.in_s + len;
    if (out_s > max) {
      out_s = max;
      in_s = Math.max(0, max - len);
    }
    return { ...s, in_s: round(in_s), out_s: round(Math.max(out_s, in_s + MIN_CLIP)) };
  });
  const texts = tl.texts.map((t) => ({ ...t, start: round(t.start * k), end: round(t.end * k) }));
  return layout({ ...tl, shots, texts });
}

// ---------- text track ----------
export function addText(tl: Timeline, at: number, text = "New text", len = 2.5): Timeline {
  const start = round(clamp(at, 0, Math.max(0, tl.duration - MIN_TEXT)));
  const item: TextItem = { id: newId("t"), text, start, end: round(Math.min(tl.duration, start + len)), highlight: [] };
  return layout({ ...tl, texts: [...tl.texts, item] });
}

export function updateText(tl: Timeline, id: string, patch: Partial<TextItem>): Timeline {
  return layout({ ...tl, texts: tl.texts.map((t) => (t.id === id ? { ...t, ...patch, highlight: patch.text != null ? keepHighlights(patch.text, patch.highlight ?? t.highlight) : patch.highlight ?? t.highlight } : t)) });
}

export function setTextStyle(tl: Timeline, id: string, patch: Partial<TextStyle>): Timeline {
  return { ...tl, texts: tl.texts.map((t) => (t.id === id ? { ...t, style: partialStyle({ ...(t.style ?? {}), ...patch }) } : t)) };
}

/** Move or resize a caption on the timeline. */
export function retimeText(tl: Timeline, id: string, start: number, end: number): Timeline {
  const s = round(clamp(start, 0, tl.duration - MIN_TEXT));
  const e = round(clamp(Math.max(end, s + MIN_TEXT), 0, tl.duration));
  return { ...tl, texts: tl.texts.map((t) => (t.id === id ? { ...t, start: s, end: e } : t)).sort((a, b) => a.start - b.start) };
}

export const removeText = (tl: Timeline, id: string): Timeline => ({ ...tl, texts: tl.texts.filter((t) => t.id !== id) });

export function splitText(tl: Timeline, id: string, at: number): Timeline {
  const t = tl.texts.find((x) => x.id === id);
  if (!t || at <= t.start + MIN_TEXT || at >= t.end - MIN_TEXT) return tl;
  const b: TextItem = { ...t, id: newId("t"), start: round(at) };
  return layout({ ...tl, texts: [...tl.texts.map((x) => (x.id === id ? { ...x, end: round(at) } : x)), b] });
}

export function toggleHighlight(tl: Timeline, id: string, word: string): Timeline {
  const t = tl.texts.find((x) => x.id === id);
  const w = cleanWord(word);
  if (!t || !w) return tl;
  const has = t.highlight.some((h) => cleanWord(h) === w);
  const highlight = has ? t.highlight.filter((h) => cleanWord(h) !== w) : [...t.highlight, word.replace(/[^\p{L}\p{N}']/gu, "")].slice(-6);
  return updateText(tl, id, { highlight });
}

/** Line captions up with the cuts: caption i spans shot i (or groups shots evenly). */
export function snapTextsToShots(tl: Timeline): Timeline {
  if (!tl.texts.length || !tl.shots.length) return tl;
  const n = tl.texts.length;
  const per = tl.shots.length / n;
  const texts = tl.texts.map((t, i) => {
    const a = tl.shots[Math.floor(i * per)];
    const b = tl.shots[Math.min(tl.shots.length - 1, Math.ceil((i + 1) * per) - 1)];
    return { ...t, start: a.start, end: b.end };
  });
  return { ...tl, texts };
}

export const cleanWord = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}']/gu, "");
function keepHighlights(text: string, hl: string[]) {
  const words = new Set(text.split(/\s+/).map(cleanWord));
  return hl.filter((h) => h.split(/\s+/).every((w) => words.has(cleanWord(w))));
}

// ---------- audio track ----------
export function addAudio(tl: Timeline, a: Omit<AudioItem, "id" | "start" | "in_s" | "out_s" | "volume" | "fade_in" | "fade_out"> & { duration?: number | null }): Timeline {
  const item: AudioItem = {
    id: newId("a"),
    audio_id: a.audio_id,
    name: a.name,
    storage_path: a.storage_path,
    url: a.url,
    start: 0,
    in_s: 0,
    out_s: round(a.duration ?? 600),
    volume: 0.6,
    fade_in: 0.5,
    fade_out: 1.5,
  };
  return { ...tl, music: true, audio: [...tl.audio.filter((x) => x.audio_id !== a.audio_id), item] };
}
export const updateAudio = (tl: Timeline, id: string, patch: Partial<AudioItem>): Timeline => ({ ...tl, audio: tl.audio.map((a) => (a.id === id ? { ...a, ...patch } : a)) });
export const removeAudio = (tl: Timeline, id: string): Timeline => ({ ...tl, audio: tl.audio.filter((a) => a.id !== id) });

/** Distinct moment ids used (for "don't reuse" rules). */
export const usedMomentIds = (tl: Timeline) => [...new Set(tl.shots.map((s) => s.moment_id).filter((x): x is string => !!x))];

/** CSS filter for a colour adjustment (shared by preview; export mirrors it with ffmpeg eq). */
export function cssFilter(c: ColorAdjust): string {
  const parts: string[] = [];
  if (c.brightness) parts.push(`brightness(${1 + c.brightness / 200})`);
  if (c.contrast) parts.push(`contrast(${1 + c.contrast / 150})`);
  if (c.saturation) parts.push(`saturate(${1 + c.saturation / 100})`);
  if (c.warmth > 0) parts.push(`sepia(${c.warmth / 250})`);
  if (c.warmth < 0) parts.push(`hue-rotate(${c.warmth / 6}deg)`);
  return parts.join(" ") || "none";
}

export const COLOR_PRESETS: { name: string; color: ColorAdjust }[] = [
  { name: "Natural", color: { ...NEUTRAL_COLOR } },
  { name: "Warm glow", color: { brightness: 6, contrast: 6, saturation: 10, warmth: 35 } },
  { name: "Clean bright", color: { brightness: 14, contrast: 4, saturation: 6, warmth: 0 } },
  { name: "Soft calm", color: { brightness: 8, contrast: -12, saturation: -12, warmth: 12 } },
  { name: "Crisp", color: { brightness: 2, contrast: 22, saturation: 14, warmth: 0 } },
  { name: "Cool", color: { brightness: 2, contrast: 8, saturation: -4, warmth: -40 } },
  { name: "Mono", color: { brightness: 4, contrast: 18, saturation: -100, warmth: 0 } },
];
