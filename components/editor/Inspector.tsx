"use client";
import { useEffect, useState } from "react";
import { ArrowLeftRight, Copy, Film, Loader2, Music2, Palette, Plus, RefreshCw, Scissors, Search, Settings2, Star, Trash2, Type, Upload, Wand2 } from "lucide-react";
import { api } from "@/lib/api";
import { audioDuration, uploadFile } from "@/lib/upload";
import {
  COLOR_PRESETS, NEUTRAL_COLOR, addAudio, addText, cleanWord, fitToDuration, removeAudio, removeText, setTextStyle, slipShot, snapTextsToShots, styleFor, toggleHighlight, updateAudio, updateShot, updateText,
} from "@/lib/edit";
import type { Motion, TextStyle, Timeline, Transition } from "@/lib/types";
import { Slider, StyleControls } from "./StyleControls";
import type { Change, Selection } from "./types";

export type Tab = "clip" | "text" | "style" | "music" | "format";
type Song = { id: string; name: string; storage_path: string; duration_s: number | null; url: string | null };

const MOTIONS: [Motion, string][] = [["none", "None"], ["zoom-in", "Zoom in"], ["zoom-out", "Zoom out"], ["pan-left", "Pan left"], ["pan-right", "Pan right"]];
const TRANSITIONS: [Transition["type"], string][] = [["cut", "Cut"], ["fade", "Fade"], ["dissolve", "Dissolve"], ["zoom", "Zoom"], ["slide-left", "Slide"], ["slide-up", "Slide up"], ["flash", "Flash"], ["blur", "Blur"]];
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];

export function Inspector(props: {
  tab: Tab;
  setTab: (t: Tab) => void;
  tl: Timeline;
  t: number;
  selection: Selection;
  setSelection: (s: Selection) => void;
  change: Change;
  locked: boolean;
  clientId: string;
  clipDurations: Record<string, number | null>;
  actions: { replace: (i: number) => void; regenerate: (i: number) => void; addClip: () => void; split: () => void; duplicate: () => void; remove: () => void; busy: boolean };
}) {
  const { tab, setTab } = props;
  const tabs: [Tab, string, React.ComponentType<{ className?: string }>][] = [["clip", "Clip", Film], ["text", "Text", Type], ["style", "Style", Palette], ["music", "Music", Music2], ["format", "Format", Settings2]];
  return (
    <div className="panel flex flex-col min-h-0 h-full">
      <div className="flex gap-1 p-1.5 border-b hairline overflow-x-auto">
        {tabs.map(([k, l, Icon]) => (
          <button key={k} onClick={() => setTab(k)} className={`flex-1 min-w-fit flex flex-col items-center justify-center gap-0.5 px-2 py-1.5 rounded-xl text-[11px] transition ${tab === k ? "bg-teal-glow text-black font-medium" : "muted hover:text-current"}`}>
            <Icon className="size-4" /> {l}
          </button>
        ))}
      </div>
      <div className="p-4 overflow-y-auto flex-1 space-y-5">
        {tab === "clip" && <ClipTab {...props} />}
        {tab === "text" && <TextTab {...props} />}
        {tab === "style" && <GlobalStyleTab {...props} />}
        {tab === "music" && <MusicTab {...props} />}
        {tab === "format" && <FormatTab {...props} />}
      </div>
    </div>
  );
}

type P = Parameters<typeof Inspector>[0];

function ClipTab({ tl, selection, change, locked, clipDurations, actions, t }: P) {
  const i = selection?.kind === "shot" ? tl.shots.findIndex((s) => s.id === selection.id) : tl.shots.findIndex((s) => t >= s.start && t < s.end);
  const s = tl.shots[i];
  if (!s) return <Empty text="Click a clip on the timeline to edit it." />;
  const set = (patch: Parameters<typeof updateShot>[2]) => change(updateShot(tl, i, patch));
  return (
    <fieldset disabled={locked} className="space-y-5">
      <div className="flex gap-3">
        <div className="w-28 aspect-video rounded-lg overflow-hidden bg-black shrink-0">{s.thumb_url && <img src={s.thumb_url} alt="" className="size-full object-cover" />}</div>
        <div className="min-w-0">
          <p className="text-sm font-medium">Clip {i + 1} of {tl.shots.length}</p>
          <p className="text-xs muted line-clamp-2">{s.description}</p>
          <p className="text-[11px] muted truncate mt-0.5">{s.clip_name} · {s.in_s.toFixed(1)}–{s.out_s.toFixed(1)}s</p>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        <Act icon={RefreshCw} label="Regenerate" onClick={() => actions.regenerate(i)} busy={actions.busy} />
        <Act icon={Search} label="Replace" onClick={() => actions.replace(i)} />
        <Act icon={Plus} label="Add clip" onClick={actions.addClip} />
        <Act icon={Scissors} label="Split" onClick={actions.split} />
        <Act icon={Copy} label="Duplicate" onClick={actions.duplicate} />
        <Act icon={Trash2} label="Delete" onClick={actions.remove} danger />
      </div>
      <div className="flex items-center gap-2">
        <span className="text-xs muted flex-1">Use earlier / later part of the footage</span>
        <button type="button" className="btn btn-ghost !p-2" onClick={() => change(slipShot(tl, i, -0.5, clipDurations[s.clip_id]))}><ArrowLeftRight className="size-4 -scale-x-100" /> −0.5s</button>
        <button type="button" className="btn btn-ghost !p-2" onClick={() => change(slipShot(tl, i, 0.5, clipDurations[s.clip_id]))}>+0.5s <ArrowLeftRight className="size-4" /></button>
      </div>
      <Section title="Speed">
        <div className="flex flex-wrap gap-1.5">{SPEEDS.map((v) => <button key={v} type="button" onClick={() => set({ speed: v })} className={`chip ${s.speed === v ? "chip-on" : ""}`}>{v}×</button>)}</div>
        <Slider label="Custom" value={s.speed} min={0.25} max={4} step={0.05} onChange={(v) => set({ speed: v })} fmt={(v) => `${v.toFixed(2)}×`} />
      </Section>
      <Section title="Crop & zoom">
        <Slider label="Zoom" value={s.crop.scale} min={1} max={3} step={0.05} onChange={(v) => set({ crop: { ...s.crop, scale: v } })} fmt={(v) => `${Math.round(v * 100)}%`} />
        <div className="grid grid-cols-2 gap-3">
          <Slider label="Focus left–right" value={s.crop.x} min={0} max={100} step={1} onChange={(v) => set({ crop: { ...s.crop, x: v } })} />
          <Slider label="Focus top–bottom" value={s.crop.y} min={0} max={100} step={1} onChange={(v) => set({ crop: { ...s.crop, y: v } })} />
        </div>
      </Section>
      <Section title="Motion">
        <div className="flex flex-wrap gap-1.5">{MOTIONS.map(([m, l]) => <button key={m} type="button" onClick={() => set({ motion: m })} className={`chip ${s.motion === m ? "chip-on" : ""}`}>{l}</button>)}</div>
      </Section>
      {i > 0 && (
        <Section title="Transition in">
          <div className="flex flex-wrap gap-1.5">{TRANSITIONS.map(([k, l]) => <button key={k} type="button" onClick={() => set({ transition: { type: k, dur: k === "cut" ? 0 : s.transition.dur || 0.35 } })} className={`chip ${s.transition.type === k ? "chip-on" : ""}`}>{l}</button>)}</div>
          {s.transition.type !== "cut" && <Slider label="Length" value={s.transition.dur} min={0.1} max={1.5} step={0.05} onChange={(v) => set({ transition: { ...s.transition, dur: v } })} fmt={(v) => `${v.toFixed(2)}s`} />}
        </Section>
      )}
      <Section title="Colour">
        <div className="flex flex-wrap gap-1.5">{COLOR_PRESETS.map((c) => <button key={c.name} type="button" onClick={() => set({ color: { ...c.color } })} className={`chip ${JSON.stringify(c.color) === JSON.stringify(s.color) ? "chip-on" : ""}`}>{c.name}</button>)}</div>
        <div className="grid grid-cols-2 gap-3">
          {(["brightness", "contrast", "saturation", "warmth"] as const).map((k) => (
            <Slider key={k} label={k[0].toUpperCase() + k.slice(1)} value={s.color[k]} min={-100} max={100} step={1} onChange={(v) => set({ color: { ...s.color, [k]: v } })} />
          ))}
        </div>
      </Section>
      <Section title="Original sound">
        <Slider label="Volume" value={s.volume} min={0} max={1} step={0.05} onChange={(v) => set({ volume: v })} fmt={(v) => (v ? `${Math.round(v * 100)}%` : "Muted")} />
      </Section>
      <div className="flex gap-2">
        <button type="button" className="btn btn-ghost text-xs flex-1 justify-center" onClick={() => change({ ...tl, shots: tl.shots.map((x, k) => ({ ...x, color: { ...s.color }, motion: s.motion, transition: k === 0 ? x.transition : s.transition.type === "cut" && i === 0 ? x.transition : { ...s.transition } })) })}>
          Apply look to all clips
        </button>
        <button type="button" className="btn btn-ghost text-xs" onClick={() => set({ color: { ...NEUTRAL_COLOR }, motion: "none", speed: 1, crop: { scale: 1, x: 50, y: 50 } })}>Reset</button>
      </div>
    </fieldset>
  );
}

function TextTab({ tl, selection, setSelection, change, locked, t }: P) {
  const item = selection?.kind === "text" ? tl.texts.find((x) => x.id === selection.id) : tl.texts.find((x) => t >= x.start && t < x.end);
  const add = () => {
    const next = addText(tl, t, "New text");
    change(next);
    setSelection({ kind: "text", id: next.texts.find((x) => !tl.texts.some((y) => y.id === x.id))!.id });
  };
  return (
    <fieldset disabled={locked} className="space-y-5">
      <button type="button" className="btn btn-primary w-full justify-center" onClick={add}><Plus className="size-4" /> Add text at playhead</button>
      {!item ? (
        <Empty text="Click a caption on the timeline or the video to edit it." />
      ) : (
        <>
          <textarea className="input min-h-20 text-base" value={item.text} maxLength={240} onChange={(e) => change(updateText(tl, item.id, { text: e.target.value }))} />
          <div>
            <p className="text-xs muted mb-1.5">Tap words to highlight</p>
            <div className="flex flex-wrap gap-1">
              {item.text.split(/\s+/).filter((w) => cleanWord(w)).map((w, k) => {
                const on = item.highlight.some((h) => cleanWord(h) === cleanWord(w));
                return <button key={k} type="button" onClick={() => change(toggleHighlight(tl, item.id, w))} className={`chip ${on ? "chip-on" : ""}`}>{w}</button>;
              })}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs muted space-y-1 block">Starts (s)<input type="number" step={0.1} className="input !py-1.5" value={item.start} onChange={(e) => change(updateText(tl, item.id, { start: Number(e.target.value) }))} /></label>
            <label className="text-xs muted space-y-1 block">Ends (s)<input type="number" step={0.1} className="input !py-1.5" value={item.end} onChange={(e) => change(updateText(tl, item.id, { end: Number(e.target.value) }))} /></label>
          </div>
          <Section title="This caption's style">
            <StyleControls style={styleFor(tl, item)} onChange={(p) => change(setTextStyle(tl, item.id, p))} />
            <div className="flex gap-2">
              <button type="button" className="btn btn-ghost text-xs flex-1 justify-center" onClick={() => change({ ...tl, style: styleFor(tl, item), texts: tl.texts.map((x) => ({ ...x, style: undefined })) })}>Use this style for all captions</button>
              <button type="button" className="btn btn-ghost text-xs" onClick={() => change(updateText(tl, item.id, { style: undefined }))}>Reset</button>
            </div>
          </Section>
          <button type="button" className="btn btn-ghost w-full justify-center !text-rose-400" onClick={() => { change(removeText(tl, item.id)); setSelection(null); }}><Trash2 className="size-4" /> Delete caption</button>
        </>
      )}
    </fieldset>
  );
}

function GlobalStyleTab({ tl, change, locked, clientId }: P) {
  const [saved, setSaved] = useState<"" | "saving" | "done">("");
  const look = COLOR_PRESETS.find((c) => tl.shots[0] && JSON.stringify(c.color) === JSON.stringify(tl.shots[0].color))?.name;
  const tr = tl.shots[1]?.transition.type;
  const saveDefault = async () => {
    setSaved("saving");
    await api(`/api/clients/${clientId}/brain/style`, { method: "POST", json: { style: tl.style, color_look: look && look !== "Natural" ? look : undefined, transitions: tr && tr !== "cut" ? tr : undefined } });
    setSaved("done");
  };
  return (
    <div className="space-y-5">
      <p className="text-xs muted">Default style for every caption in this Reel. Captions you styled one by one keep their changes.</p>
      <StyleControls disabled={locked} style={tl.style} onChange={(p: Partial<TextStyle>) => change({ ...tl, style: { ...tl.style, ...p } })} />
      <button type="button" disabled={locked} className="btn btn-ghost w-full justify-center" onClick={() => change(snapTextsToShots(tl))}>Line captions up with the cuts</button>
      <button type="button" onClick={saveDefault} className="btn btn-primary w-full justify-center">
        {saved === "saving" ? <Loader2 className="size-4 animate-spin" /> : <Star className="size-4" />} {saved === "done" ? "Saved as your brand default" : "Make this my brand default"}
      </button>
      <p className="text-[11px] muted">Future Reels, including Autopilot, will use this text style{look && look !== "Natural" ? `, the “${look}” colour look` : ""}{tr && tr !== "cut" ? ` and ${tr} transitions` : ""}.</p>
    </div>
  );
}

function MusicTab({ tl, change, locked, clientId, selection, setSelection }: P) {
  const [songs, setSongs] = useState<Song[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => {
    api<{ audio: Song[] }>(`/api/clients/${clientId}/audio`).then((d) => setSongs(d.audio)).catch(() => setSongs([]));
  }, [clientId]);
  const upload = async (file: File) => {
    setBusy(true);
    setErr("");
    try {
      const [slot, dur] = await Promise.all([uploadFile(clientId, file, "music"), audioDuration(file)]);
      const { audio } = await api<{ audio: Song }>(`/api/clients/${clientId}/audio`, { method: "POST", json: { path: slot.path, name: file.name.replace(/\.[^.]+$/, ""), duration_s: dur } });
      setSongs((s) => [audio, ...(s ?? [])]);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const sel = selection?.kind === "audio" ? tl.audio.find((a) => a.id === selection.id) : tl.audio[0];
  return (
    <div className="space-y-5">
      {sel && (
        <Section title={`On the timeline: ${sel.name}`}>
          <fieldset disabled={locked} className="space-y-3">
            <Slider label="Volume" value={sel.volume} min={0} max={1} step={0.05} onChange={(v) => change(updateAudio(tl, sel.id, { volume: v }))} fmt={(v) => `${Math.round(v * 100)}%`} />
            <div className="grid grid-cols-2 gap-3">
              <Slider label="Fade in" value={sel.fade_in} min={0} max={5} step={0.1} onChange={(v) => change(updateAudio(tl, sel.id, { fade_in: v }))} fmt={(v) => `${v.toFixed(1)}s`} />
              <Slider label="Fade out" value={sel.fade_out} min={0} max={5} step={0.1} onChange={(v) => change(updateAudio(tl, sel.id, { fade_out: v }))} fmt={(v) => `${v.toFixed(1)}s`} />
            </div>
            <Slider label="Start song from" value={sel.in_s} min={0} max={Math.max(0, sel.out_s - 2)} step={0.5} onChange={(v) => change(updateAudio(tl, sel.id, { in_s: v }))} fmt={(v) => `${v.toFixed(1)}s`} />
            <button type="button" className="btn btn-ghost w-full justify-center !text-rose-400" onClick={() => { change(removeAudio(tl, sel.id)); setSelection(null); }}><Trash2 className="size-4" /> Remove from Reel</button>
          </fieldset>
        </Section>
      )}
      <Section title="Music library">
        <label className={`btn btn-ghost w-full justify-center cursor-pointer ${busy ? "opacity-60" : ""}`}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />} Upload a song (MP3, M4A, WAV)
          <input type="file" hidden accept="audio/*" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ""; }} />
        </label>
        {err && <p className="text-xs text-rose-400">{err}</p>}
        <p className="text-[11px] muted">Use music you have the rights to. For trending sounds, add them in Instagram when posting.</p>
        {!songs ? <div className="h-16 skeleton rounded-xl" /> : !songs.length ? <p className="text-sm muted">No songs yet.</p> : (
          <div className="space-y-1.5">
            {songs.map((s) => (
              <div key={s.id} className="panel-2 p-2.5 flex items-center gap-2">
                <Music2 className="size-4 text-teal-glow shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm truncate">{s.name}</p>
                  {s.url && <audio src={s.url} controls preload="none" className="h-7 w-full mt-1" />}
                </div>
                <button type="button" disabled={locked} className="btn btn-primary !py-1.5 !px-2.5 text-xs" onClick={() => change(addAudio(tl, { audio_id: s.id, name: s.name, storage_path: s.storage_path, url: s.url, duration: s.duration_s }))}>Use</button>
              </div>
            ))}
          </div>
        )}
      </Section>
      <Section title="Clip sound">
        <div className="flex gap-2">
          <button type="button" disabled={locked} className="btn btn-ghost text-xs flex-1 justify-center" onClick={() => change({ ...tl, shots: tl.shots.map((s) => ({ ...s, volume: 0 })) })}>Mute all clips</button>
          <button type="button" disabled={locked} className="btn btn-ghost text-xs flex-1 justify-center" onClick={() => change({ ...tl, shots: tl.shots.map((s) => ({ ...s, volume: 1 })) })}>Unmute all</button>
        </div>
      </Section>
    </div>
  );
}

function FormatTab({ tl, change, locked, clipDurations }: P) {
  const [custom, setCustom] = useState(Math.round(tl.duration));
  return (
    <fieldset disabled={locked} className="space-y-5">
      <Section title={`Length · ${tl.duration.toFixed(1)}s`}>
        <p className="text-xs muted">Stretches or tightens every clip and caption to fit.</p>
        <div className="flex flex-wrap gap-1.5">
          {[7, 15, 30, 45, 60, 90].map((s) => <button key={s} type="button" onClick={() => change(fitToDuration(tl, s, clipDurations))} className={`chip ${Math.round(tl.duration) === s ? "chip-on" : ""}`}>{s}s</button>)}
        </div>
        <div className="flex gap-2">
          <input type="number" min={3} max={180} className="input !py-1.5" value={custom} onChange={(e) => setCustom(Number(e.target.value))} />
          <button type="button" className="btn btn-ghost" onClick={() => change(fitToDuration(tl, Math.min(180, Math.max(3, custom)), clipDurations))}>Set</button>
        </div>
      </Section>
      <Section title="Whole-Reel look">
        <div className="flex flex-wrap gap-1.5">{COLOR_PRESETS.map((c) => <button key={c.name} type="button" onClick={() => change({ ...tl, shots: tl.shots.map((s) => ({ ...s, color: { ...c.color } })) })} className="chip">{c.name}</button>)}</div>
        <p className="text-xs muted mt-2">Transitions on every cut</p>
        <div className="flex flex-wrap gap-1.5">{TRANSITIONS.map(([k, l]) => <button key={k} type="button" onClick={() => change({ ...tl, shots: tl.shots.map((s, i) => ({ ...s, transition: i === 0 ? s.transition : { type: k, dur: k === "cut" ? 0 : 0.35 } })) })} className="chip">{l}</button>)}</div>
        <p className="text-xs muted mt-2">Motion on every clip</p>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className="chip" onClick={() => change({ ...tl, shots: tl.shots.map((s, i) => ({ ...s, motion: (i % 2 ? "zoom-out" : "zoom-in") as Motion })) })}>Alternate zooms</button>
          {MOTIONS.map(([m, l]) => <button key={m} type="button" onClick={() => change({ ...tl, shots: tl.shots.map((s) => ({ ...s, motion: m })) })} className="chip">{l}</button>)}
        </div>
      </Section>
      <Section title="Background">
        <div className="flex gap-2 items-center">
          <input type="color" value={tl.bg} onChange={(e) => change({ ...tl, bg: e.target.value })} className="size-8 rounded-md bg-transparent" />
          <span className="text-xs muted">Shows behind zoomed-out or sliding clips</span>
        </div>
      </Section>
      <p className="text-xs muted">Format: 9:16 vertical (1080×1920), Instagram Reels safe zones respected.</p>
    </fieldset>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2.5">
      <p className="label">{title}</p>
      {children}
    </div>
  );
}
function Empty({ text }: { text: string }) {
  return <div className="panel-2 p-6 text-center text-sm muted"><Wand2 className="size-5 mx-auto mb-2 text-teal-glow" />{text}</div>;
}
function Act({ icon: Icon, label, onClick, danger, busy }: { icon: React.ComponentType<{ className?: string }>; label: string; onClick: () => void; danger?: boolean; busy?: boolean }) {
  return (
    <button type="button" onClick={onClick} className={`btn btn-ghost !px-2 !py-2 flex-col !gap-1 text-[11px] ${danger ? "!text-rose-400" : ""}`}>
      {busy && label === "Regenerate" ? <Loader2 className="size-4 animate-spin" /> : <Icon className="size-4" />} {label}
    </button>
  );
}
