"use client";
import { AlignCenter, AlignLeft, AlignRight } from "lucide-react";
import { FONTS } from "@/lib/edit";
import { fontFamily } from "@/lib/fontmap";
import type { TextStyle } from "@/lib/types";

const ANIMS: [TextStyle["animation"], string][] = [["fade-slide", "Slide up"], ["fade", "Fade"], ["pop", "Pop"], ["typewriter", "Typewriter"], ["word", "Word by word"], ["none", "None"]];
const BGS: [TextStyle["background"], string][] = [["pill", "Pill"], ["box", "Box"], ["shadow", "Shadow"], ["outline", "Outline"], ["none", "Plain"]];
const SWATCHES = ["#ffffff", "#000000", "#2ef2d6", "#ffd84d", "#ff5c8a", "#7c5cff", "#ff8a3d", "#a7f3d0"];

/** Caption style controls, shared by "this caption" and "all captions". */
export function StyleControls({ style, onChange, disabled }: { style: TextStyle; onChange: (patch: Partial<TextStyle>) => void; disabled?: boolean }) {
  return (
    <fieldset disabled={disabled} className="space-y-4">
      <div>
        <p className="text-xs muted mb-1.5">Font</p>
        <div className="grid grid-cols-2 gap-1.5">
          {FONTS.map((f) => (
            <button key={f} type="button" onClick={() => onChange({ font: f })} className={`rounded-lg px-2.5 py-2 text-left text-sm border hairline transition ${style.font === f ? "ring-2 ring-teal-glow" : "hover:bg-white/5"}`} style={{ fontFamily: fontFamily(f), fontWeight: 700 }}>
              {f}
            </button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Slider label="Size" value={style.size} min={3} max={14} step={0.2} onChange={(v) => onChange({ size: v })} fmt={(v) => v.toFixed(1)} />
        <Slider label="Weight" value={style.weight} min={300} max={900} step={100} onChange={(v) => onChange({ weight: v })} />
        <Slider label="From top" value={style.position} min={5} max={92} step={1} onChange={(v) => onChange({ position: v })} fmt={(v) => `${Math.round(v)}%`} />
        <Slider label="From left" value={style.x} min={10} max={90} step={1} onChange={(v) => onChange({ x: v })} fmt={(v) => `${Math.round(v)}%`} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <ColorPick label="Text" value={style.color} onChange={(v) => onChange({ color: v })} />
        <ColorPick label="Highlight" value={style.highlight} onChange={(v) => onChange({ highlight: v })} />
      </div>
      <div>
        <p className="text-xs muted mb-1.5">Background</p>
        <div className="flex flex-wrap gap-1.5">
          {BGS.map(([b, l]) => <button key={b} type="button" onClick={() => onChange({ background: b })} className={`chip ${style.background === b ? "chip-on" : ""}`}>{l}</button>)}
        </div>
        {(style.background === "pill" || style.background === "box" || style.background === "outline") && (
          <div className="grid grid-cols-2 gap-3 mt-3">
            <ColorPick label={style.background === "outline" ? "Outline" : "Box colour"} value={style.bgColor} onChange={(v) => onChange({ bgColor: v })} />
            {style.background !== "outline" && <Slider label="Opacity" value={style.bgOpacity} min={0} max={1} step={0.05} onChange={(v) => onChange({ bgOpacity: v })} fmt={(v) => `${Math.round(v * 100)}%`} />}
          </div>
        )}
      </div>
      <div>
        <p className="text-xs muted mb-1.5">Animation</p>
        <div className="flex flex-wrap gap-1.5">
          {ANIMS.map(([a, l]) => <button key={a} type="button" onClick={() => onChange({ animation: a })} className={`chip ${style.animation === a ? "chip-on" : ""}`}>{l}</button>)}
        </div>
      </div>
      <div className="flex items-center gap-3">
        <div className="flex gap-1">
          {([["left", AlignLeft], ["center", AlignCenter], ["right", AlignRight]] as const).map(([a, Icon]) => (
            <button key={a} type="button" onClick={() => onChange({ align: a })} className={`btn !p-2 ${style.align === a ? "btn-primary" : "btn-ghost"}`}><Icon className="size-4" /></button>
          ))}
        </div>
        <button type="button" onClick={() => onChange({ case: style.case === "upper" ? "none" : "upper" })} className={`chip ${style.case === "upper" ? "chip-on" : ""}`}>ALL CAPS</button>
      </div>
    </fieldset>
  );
}

export function Slider({ label, value, min, max, step, onChange, fmt }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; fmt?: (v: number) => string }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs muted flex justify-between"><span>{label}</span><span className="tabular-nums">{fmt ? fmt(value) : value}</span></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-[#2ef2d6]" />
    </label>
  );
}

function ColorPick({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="space-y-1">
      <span className="text-xs muted">{label}</span>
      <div className="flex items-center gap-1 flex-wrap">
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="size-7 rounded-md bg-transparent cursor-pointer" />
        {SWATCHES.slice(0, 5).map((c) => <button key={c} type="button" onClick={() => onChange(c)} className={`size-5 rounded-full ring-1 ring-white/20 ${value.toLowerCase() === c ? "ring-2 ring-teal-glow" : ""}`} style={{ background: c }} aria-label={c} />)}
      </div>
    </div>
  );
}
