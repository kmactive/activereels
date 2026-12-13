// The Brand Brain: everything the app knows about a client's strategy.
// Filled by the onboarding interview + uploaded examples, then used automatically
// when writing hooks, choosing shots, pacing cuts and styling text. Pure (no server deps).

export type Pillar = { name: string; description?: string; weight?: number; topics?: string[] };

export type BrandProfile = {
  brand?: { name?: string; person?: string; one_liner?: string; mission?: string; offer?: string };
  goals?: string[];
  audience?: { who?: string; pains?: string[]; desires?: string[]; level?: string };
  pillars?: Pillar[];
  voice?: { tone?: string[]; do?: string[]; dont?: string[]; banned_words?: string[]; signature_phrases?: string[] };
  hooks?: { styles?: string[]; formulas?: string[]; examples?: string[]; max_words?: number };
  cta?: { primary?: string; variants?: string[] };
  compliance?: string[];
  text_style?: {
    font?: string;
    case?: "none" | "upper";
    color?: string;
    highlight?: string;
    background?: "pill" | "shadow" | "box" | "outline" | "none";
    position?: number;
    animation?: string;
    notes?: string;
  };
  editing?: {
    pace?: "calm" | "medium" | "fast";
    min_shot_s?: number;
    max_shot_s?: number;
    first_shot?: string;
    prefer_framing?: string[];
    avoid?: string[];
    transitions?: string;
    color_look?: string;
    music_vibe?: string;
    default_length_s?: 15 | 30 | 45;
    notes?: string[];
  };
  cadence?: { reels_per_week?: number; best_lengths?: number[] };
  references?: { source_id?: string; title?: string; takeaway: string }[];
  learned?: string[];
};

export const PROFILE_SECTIONS: { key: keyof BrandProfile; label: string; weight: number }[] = [
  { key: "brand", label: "Brand", weight: 10 },
  { key: "goals", label: "Goals", weight: 8 },
  { key: "audience", label: "Audience", weight: 12 },
  { key: "pillars", label: "Content pillars", weight: 14 },
  { key: "voice", label: "Voice", weight: 12 },
  { key: "hooks", label: "Hooks", weight: 12 },
  { key: "cta", label: "Call to action", weight: 6 },
  { key: "compliance", label: "Rules & claims", weight: 6 },
  { key: "text_style", label: "Text on screen", weight: 8 },
  { key: "editing", label: "Editing style", weight: 12 },
];

const filled = (v: unknown): boolean => {
  if (v == null) return false;
  if (typeof v === "string") return v.trim().length > 0;
  if (typeof v === "number" || typeof v === "boolean") return true;
  if (Array.isArray(v)) return v.some(filled);
  if (typeof v === "object") return Object.values(v as object).some(filled);
  return false;
};

/** 0–100: how much of the strategy is known. */
export function completeness(p: BrandProfile): number {
  return PROFILE_SECTIONS.reduce((s, sec) => s + (filled(p[sec.key]) ? sec.weight : 0), 0);
}

export const missingSections = (p: BrandProfile) => PROFILE_SECTIONS.filter((s) => !filled(p[s.key])).map((s) => s.label);

/** Deep-merge an AI update. Objects merge, arrays and values replace, null/empty are ignored. */
/** With `append`, lists are added to instead of replaced (used for what uploads teach us). */
export function mergeProfile(base: BrandProfile, patch: unknown, opts: { append?: boolean } = {}): BrandProfile {
  return merge(base, patch, !!opts.append) as BrandProfile;
}
function merge(a: unknown, b: unknown, append: boolean): unknown {
  if (b == null || (typeof b === "string" && !b.trim())) return a;
  if (Array.isArray(b)) {
    const clean = b.filter((x) => x != null && !(typeof x === "string" && !x.trim()));
    if (!clean.length) return a;
    return dedupe(append && Array.isArray(a) ? [...a, ...clean] : clean);
  }
  if (typeof b === "object") {
    const out: Record<string, unknown> = { ...((typeof a === "object" && a && !Array.isArray(a) ? a : {}) as object) };
    for (const [k, v] of Object.entries(b as object)) out[k] = merge(out[k], v, append);
    return out;
  }
  if (append && a != null && !(typeof a === "string" && !a.trim())) return a; // uploads never overwrite answers
  return b;
}
function dedupe(arr: unknown[]) {
  const seen = new Set<string>();
  return arr.filter((x) => {
    const k = JSON.stringify(x).toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Pillar to use next, weighted by the strategy and by what was posted recently. */
export function pickPillars(p: BrandProfile, count: number, recent: string[]): string[] {
  const pillars = (p.pillars ?? []).filter((x) => x.name);
  if (!pillars.length) return Array(count).fill("");
  const totalW = pillars.reduce((s, x) => s + (x.weight || 1), 0);
  const tally = new Map<string, number>();
  for (const r of recent) tally.set(r, (tally.get(r) ?? 0) + 1);
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    // Largest deficit between target share and actual share goes next.
    const n = recent.length + out.length + 1;
    let best = pillars[0].name;
    let bestGap = -Infinity;
    for (const x of pillars) {
      const target = ((x.weight || 1) / totalW) * n;
      const gap = target - (tally.get(x.name) ?? 0);
      if (gap > bestGap) [best, bestGap] = [x.name, gap];
    }
    out.push(best);
    tally.set(best, (tally.get(best) ?? 0) + 1);
  }
  return out;
}

/** Shot length range from the editing pace. */
export function shotRange(p: BrandProfile): { min: number; max: number } {
  const e = p.editing ?? {};
  const base = e.pace === "fast" ? { min: 1.2, max: 2.8 } : e.pace === "calm" ? { min: 3, max: 6 } : { min: 2.2, max: 4.5 };
  const min = clampN(e.min_shot_s ?? base.min, 0.8, 8);
  const max = clampN(Math.max(e.max_shot_s ?? base.max, min + 0.5), min + 0.5, 10);
  return { min, max };
}
const clampN = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number(x) || lo));

/** Compact, prompt-ready summary of the strategy. Used by every AI step. */
export function brandContext(p: BrandProfile, fallback?: string | null): string {
  const L: string[] = [];
  const j = (a?: string[]) => (a ?? []).filter(Boolean).join("; ");
  if (p.brand) L.push(`Brand: ${[p.brand.name, p.brand.person && `on camera: ${p.brand.person}`, p.brand.one_liner, p.brand.mission, p.brand.offer && `offer: ${p.brand.offer}`].filter(Boolean).join(" · ")}`);
  if (p.goals?.length) L.push(`Goals: ${j(p.goals)}`);
  if (p.audience) L.push(`Audience: ${[p.audience.who, p.audience.level, p.audience.pains?.length && `pains: ${j(p.audience.pains)}`, p.audience.desires?.length && `wants: ${j(p.audience.desires)}`].filter(Boolean).join(" · ")}`);
  if (p.pillars?.length) L.push(`Content pillars: ${p.pillars.map((x) => `${x.name}${x.weight ? ` (${x.weight}%)` : ""}${x.description ? ` – ${x.description}` : ""}${x.topics?.length ? ` [topics: ${x.topics.slice(0, 6).join(", ")}]` : ""}`).join(" | ")}`);
  if (p.voice) L.push(`Voice: ${[j(p.voice.tone), p.voice.do?.length && `do: ${j(p.voice.do)}`, p.voice.dont?.length && `don't: ${j(p.voice.dont)}`, p.voice.banned_words?.length && `never use: ${j(p.voice.banned_words)}`, p.voice.signature_phrases?.length && `signature phrases: ${j(p.voice.signature_phrases)}`].filter(Boolean).join(" · ")}`);
  if (p.hooks) L.push(`Hooks: ${[p.hooks.styles?.length && `styles: ${j(p.hooks.styles)}`, p.hooks.formulas?.length && `formulas: ${j(p.hooks.formulas)}`, p.hooks.examples?.length && `examples they like: ${j(p.hooks.examples)}`, p.hooks.max_words && `max ${p.hooks.max_words} words`].filter(Boolean).join(" · ")}`);
  if (p.cta) L.push(`Call to action: ${[p.cta.primary, j(p.cta.variants)].filter(Boolean).join(" / ")}`);
  if (p.compliance?.length) L.push(`Rules (must follow): ${j(p.compliance)}`);
  if (p.editing) L.push(`Editing style: ${[p.editing.pace && `${p.editing.pace} pace`, p.editing.first_shot && `first shot: ${p.editing.first_shot}`, p.editing.prefer_framing?.length && `prefer: ${j(p.editing.prefer_framing)}`, p.editing.avoid?.length && `avoid: ${j(p.editing.avoid)}`, p.editing.transitions && `transitions: ${p.editing.transitions}`, p.editing.color_look && `look: ${p.editing.color_look}`, p.editing.music_vibe && `music: ${p.editing.music_vibe}`, j(p.editing.notes)].filter(Boolean).join(" · ")}`);
  if (p.text_style?.notes) L.push(`Text on screen: ${p.text_style.notes}`);
  if (p.references?.length) L.push(`From their reference examples: ${p.references.slice(-8).map((r) => r.takeaway).join("; ")}`);
  if (p.learned?.length) L.push(`Learned from their edits: ${p.learned.slice(-10).join("; ")}`);
  if (!L.length && fallback) L.push(fallback);
  return L.join("\n");
}
