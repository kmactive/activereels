"use client";
import { useState } from "react";
import { ChevronDown, Plus, X } from "lucide-react";
import { PROFILE_SECTIONS, type BrandProfile, type Pillar } from "@/lib/brand";
import { FONTS } from "@/lib/edit";

type Field =
  | { k: string; label: string; type: "text" | "textarea" | "list" | "number" | "color" }
  | { k: string; label: string; type: "select"; options: (string | number)[] };

const FIELDS: Record<string, Field[]> = {
  brand: [
    { k: "name", label: "Brand name", type: "text" },
    { k: "person", label: "Who's on camera", type: "text" },
    { k: "one_liner", label: "What they do, in one line", type: "text" },
    { k: "mission", label: "Mission", type: "textarea" },
    { k: "offer", label: "Main offer", type: "text" },
  ],
  audience: [
    { k: "who", label: "Ideal viewer", type: "textarea" },
    { k: "level", label: "How much they already know", type: "text" },
    { k: "pains", label: "What they struggle with", type: "list" },
    { k: "desires", label: "What they want", type: "list" },
  ],
  voice: [
    { k: "tone", label: "Tone", type: "list" },
    { k: "do", label: "Always", type: "list" },
    { k: "dont", label: "Never", type: "list" },
    { k: "banned_words", label: "Banned words", type: "list" },
    { k: "signature_phrases", label: "Signature phrases", type: "list" },
  ],
  hooks: [
    { k: "styles", label: "Hook styles that work", type: "list" },
    { k: "formulas", label: "Formulas", type: "list" },
    { k: "examples", label: "Examples they love", type: "list" },
    { k: "max_words", label: "Max words in a hook", type: "number" },
  ],
  cta: [
    { k: "primary", label: "Main call to action", type: "text" },
    { k: "variants", label: "Other versions", type: "list" },
  ],
  text_style: [
    { k: "font", label: "Font", type: "select", options: [...FONTS] },
    { k: "case", label: "Letter case", type: "select", options: ["none", "upper"] },
    { k: "color", label: "Text colour", type: "color" },
    { k: "highlight", label: "Highlight colour", type: "color" },
    { k: "background", label: "Background", type: "select", options: ["pill", "box", "shadow", "outline", "none"] },
    { k: "position", label: "Height on screen (% from top)", type: "number" },
    { k: "animation", label: "Animation", type: "select", options: ["fade-slide", "fade", "pop", "typewriter", "word", "none"] },
    { k: "notes", label: "Notes", type: "textarea" },
  ],
  editing: [
    { k: "pace", label: "Pace", type: "select", options: ["calm", "medium", "fast"] },
    { k: "min_shot_s", label: "Shortest shot (s)", type: "number" },
    { k: "max_shot_s", label: "Longest shot (s)", type: "number" },
    { k: "default_length_s", label: "Usual length (s)", type: "select", options: [15, 30, 45] },
    { k: "first_shot", label: "First shot", type: "text" },
    { k: "prefer_framing", label: "Favourite shots", type: "list" },
    { k: "avoid", label: "Avoid", type: "list" },
    { k: "transitions", label: "Transitions", type: "text" },
    { k: "color_look", label: "Colour look", type: "text" },
    { k: "music_vibe", label: "Music vibe", type: "text" },
    { k: "notes", label: "Other notes", type: "list" },
  ],
};

const LIST_SECTIONS: Record<string, string> = { goals: "Goals", compliance: "Rules the content must follow" };

export function ProfileEditor({ profile, onChange }: { profile: BrandProfile; onChange: (p: BrandProfile) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const set = (key: keyof BrandProfile, value: unknown) => onChange({ ...profile, [key]: value });
  return (
    <div className="space-y-2">
      {PROFILE_SECTIONS.map((sec) => {
        const value = profile[sec.key];
        const has = value != null && JSON.stringify(value) !== "{}" && JSON.stringify(value) !== "[]";
        const isOpen = open === sec.key;
        return (
          <div key={sec.key} className={`panel-2 overflow-hidden transition-all ${isOpen ? "ring-1 ring-teal-glow/30" : ""}`}>
            <button onClick={() => setOpen(isOpen ? null : sec.key)} className="w-full flex items-center gap-3 px-4 py-3 text-left">
              <span className={`size-2 rounded-full shrink-0 ${has ? "bg-teal-glow shadow-glow" : "bg-[var(--line)] ring-1 ring-[var(--muted)]/40"}`} />
              <span className="font-medium text-sm flex-1">{sec.label}</span>
              {!isOpen && <span className="text-xs muted truncate max-w-[55%]">{summary(value)}</span>}
              <ChevronDown className={`size-4 muted transition-transform ${isOpen ? "rotate-180" : ""}`} />
            </button>
            {isOpen && (
              <div className="px-4 pb-4 space-y-3">
                {sec.key === "pillars" ? (
                  <PillarsEditor pillars={profile.pillars ?? []} onChange={(v) => set("pillars", v)} />
                ) : LIST_SECTIONS[sec.key] ? (
                  <ListInput label={LIST_SECTIONS[sec.key]} value={(value as string[]) ?? []} onChange={(v) => set(sec.key, v)} />
                ) : (
                  (FIELDS[sec.key] ?? []).map((f) => (
                    <FieldInput
                      key={f.k}
                      field={f}
                      value={((value ?? {}) as Record<string, unknown>)[f.k]}
                      onChange={(v) => set(sec.key, { ...((value ?? {}) as object), [f.k]: v })}
                    />
                  ))
                )}
              </div>
            )}
          </div>
        );
      })}
      {(profile.learned?.length ?? 0) > 0 && (
        <div className="panel-2 p-4 space-y-2">
          <p className="label">Learned from your edits</p>
          <ListInput label="" value={profile.learned ?? []} onChange={(v) => set("learned", v)} />
        </div>
      )}
      {(profile.references?.length ?? 0) > 0 && (
        <div className="panel-2 p-4 space-y-2">
          <p className="label">From your examples</p>
          <ul className="space-y-1.5">
            {profile.references!.slice(-12).map((r, i) => (
              <li key={i} className="text-xs leading-snug flex gap-2">
                <span className="text-teal-deep dark:text-teal-glow">•</span>
                <span>{r.takeaway}<span className="muted"> · {r.title}</span></span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function summary(v: unknown): string {
  if (v == null) return "Not yet";
  if (Array.isArray(v)) return v.map((x) => (typeof x === "object" && x ? (x as Pillar).name : String(x))).filter(Boolean).slice(0, 4).join(", ") || "Not yet";
  if (typeof v === "object") {
    const vals = Object.values(v as object).flatMap((x) => (Array.isArray(x) ? x : [x])).filter((x) => typeof x === "string" || typeof x === "number");
    return vals.slice(0, 3).join(" · ") || "Not yet";
  }
  return String(v);
}

function FieldInput({ field, value, onChange }: { field: Field; value: unknown; onChange: (v: unknown) => void }) {
  if (field.type === "list") return <ListInput label={field.label} value={(value as string[]) ?? []} onChange={onChange} />;
  return (
    <label className="block space-y-1">
      <span className="text-xs muted">{field.label}</span>
      {field.type === "textarea" ? (
        <textarea className="input text-sm min-h-16" value={(value as string) ?? ""} onChange={(e) => onChange(e.target.value)} />
      ) : field.type === "select" ? (
        <select className="input text-sm" value={value == null ? "" : String(value)} onChange={(e) => onChange(typeof field.options[0] === "number" ? Number(e.target.value) : e.target.value)}>
          <option value="">Let the AI decide</option>
          {field.options.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      ) : field.type === "color" ? (
        <div className="flex items-center gap-2">
          <input type="color" className="size-9 rounded-lg bg-transparent" value={(value as string) || "#ffffff"} onChange={(e) => onChange(e.target.value)} />
          <input className="input text-sm" value={(value as string) ?? ""} onChange={(e) => onChange(e.target.value)} placeholder="#ffffff" />
        </div>
      ) : field.type === "number" ? (
        <input type="number" step="0.1" className="input text-sm" value={value == null ? "" : String(value)} onChange={(e) => onChange(e.target.value === "" ? undefined : Number(e.target.value))} />
      ) : (
        <input className="input text-sm" value={(value as string) ?? ""} onChange={(e) => onChange(e.target.value)} />
      )}
    </label>
  );
}

export function ListInput({ label, value, onChange }: { label: string; value: string[]; onChange: (v: string[]) => void }) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const v = draft.trim();
    if (v) onChange([...value, v]);
    setDraft("");
  };
  return (
    <div className="space-y-1.5">
      {label && <span className="text-xs muted">{label}</span>}
      <div className="flex flex-wrap gap-1.5">
        {value.map((x, i) => (
          <span key={i} className="chip !text-[var(--text)] !py-1">
            {x}
            <button onClick={() => onChange(value.filter((_, j) => j !== i))} className="muted hover:text-rose-400"><X className="size-3" /></button>
          </span>
        ))}
      </div>
      <div className="flex gap-1.5">
        <input className="input text-sm !py-2" value={draft} placeholder="Add…" onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), add())} />
        <button onClick={add} className="btn btn-ghost !p-2" aria-label="Add"><Plus className="size-4" /></button>
      </div>
    </div>
  );
}

function PillarsEditor({ pillars, onChange }: { pillars: Pillar[]; onChange: (p: Pillar[]) => void }) {
  const total = pillars.reduce((s, p) => s + (p.weight || 0), 0);
  const upd = (i: number, patch: Partial<Pillar>) => onChange(pillars.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  return (
    <div className="space-y-3">
      {pillars.map((p, i) => (
        <div key={i} className="rounded-xl border hairline p-3 space-y-2">
          <div className="flex gap-2 items-center">
            <input className="input text-sm !py-2 font-medium" value={p.name} onChange={(e) => upd(i, { name: e.target.value })} />
            <input type="number" className="input text-sm !py-2 !w-20" value={p.weight ?? ""} placeholder="%" onChange={(e) => upd(i, { weight: Number(e.target.value) || undefined })} />
            <span className="text-xs muted">%</span>
            <button onClick={() => onChange(pillars.filter((_, j) => j !== i))} className="muted hover:text-rose-400 p-1"><X className="size-4" /></button>
          </div>
          <input className="input text-xs !py-2" value={p.description ?? ""} placeholder="What it covers" onChange={(e) => upd(i, { description: e.target.value })} />
          <ListInput label="Topic ideas" value={p.topics ?? []} onChange={(v) => upd(i, { topics: v })} />
        </div>
      ))}
      <div className="flex items-center justify-between">
        <button className="text-sm text-teal-deep dark:text-teal-glow inline-flex items-center gap-1" onClick={() => onChange([...pillars, { name: "New pillar", weight: 10 }])}>
          <Plus className="size-4" /> Add pillar
        </button>
        {pillars.length > 0 && <span className={`text-xs ${Math.abs(total - 100) > 5 ? "text-amber-400" : "muted"}`}>Total {total}%</span>}
      </div>
    </div>
  );
}
