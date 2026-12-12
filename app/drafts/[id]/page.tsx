"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight, Loader2, Repeat, Save, Search, User, X } from "lucide-react";
import { api } from "@/lib/api";
import { PhonePreview } from "@/components/PhonePreview";
import { MomentCard } from "@/components/MomentCard";
import { cleanWord, nudgeShot, setText, swapShot, toggleHighlight } from "@/lib/edit";
import type { Draft, Moment, TextStyle, Timeline } from "@/lib/types";

type Loaded = {
  draft: Draft & { client_id: string; briefs: { id: string; hook: string }; clients: { id: string; name: string } };
  clipDurations: Record<string, number | null>;
};

export default function DraftEditor() {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<Loaded | null>(null);
  const [tl, setTl] = useState<Timeline | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [swapIdx, setSwapIdx] = useState<number | null>(null);
  const [previewKey, setPreviewKey] = useState(0);

  useEffect(() => {
    api<Loaded>(`/api/drafts/${id}`).then((d) => {
      setData(d);
      setTl(d.draft.timeline);
    }).catch((e) => setMsg(e.message));
  }, [id]);

  // Warn before leaving with unsaved edits.
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const change = useCallback((next: Timeline, remountPreview = false) => {
    setTl(next);
    setDirty(true);
    setMsg(null);
    if (remountPreview) setPreviewKey((k) => k + 1);
  }, []);

  const save = async () => {
    if (!tl) return;
    setSaving(true);
    try {
      await api(`/api/drafts/${id}`, { method: "PATCH", json: { timeline: tl } });
      setDirty(false);
      setMsg("Saved");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Couldn't save");
    } finally {
      setSaving(false);
    }
  };

  if (msg && !data) return <p className="pt-10 muted">{msg}</p>;
  if (!data || !tl) return <div className="grid md:grid-cols-[320px_1fr] gap-6 pt-10"><div className="h-[600px] rounded-3xl skeleton" /><div className="h-[600px] rounded-3xl skeleton" /></div>;
  const { draft, clipDurations } = data;
  const locked = draft.status === "exported";

  return (
    <div className="pt-4 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link href={`/briefs/${draft.brief_id}`} className="inline-flex items-center gap-1.5 text-sm muted hover:text-current">
            <ArrowLeft className="size-4" /> {draft.clients?.name} · all drafts
          </Link>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight mt-1">Edit draft {draft.variant}<span className="muted font-normal"> · {draft.label}</span></h1>
        </div>
        <div className="flex items-center gap-3">
          {msg && <span className={`text-sm ${msg === "Saved" ? "text-teal-deep dark:text-teal-glow" : "text-red-500"}`}>{msg}</span>}
          {dirty && !msg && <span className="text-sm muted">Unsaved changes</span>}
          <button onClick={save} disabled={!dirty || saving || locked} className="btn btn-primary">
            {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />} Save
          </button>
        </div>
      </div>
      {locked && <p className="panel p-4 text-sm">This draft was exported, so it&apos;s read-only. Make a new draft from the brief to change it.</p>}

      <div className="grid lg:grid-cols-[320px_1fr] gap-6 items-start">
        <div className="lg:sticky lg:top-6">
          <PhonePreview key={previewKey} timeline={tl} />
        </div>

        <div className="space-y-6">
          <section className="panel p-5 space-y-4">
            <div>
              <p className="label">On-screen text</p>
              <p className="text-xs muted mt-1">Edit the words. Click a word to highlight it in the brand colour (up to 3 per line).</p>
            </div>
            {tl.texts.map((t, i) => (
              <div key={t.id} className="space-y-2">
                <div className="flex items-center gap-2">
                  <span className="chip tabular-nums shrink-0">{i === 0 ? "Hook" : `Line ${i}`} · {t.start.toFixed(1)}–{t.end.toFixed(1)}s</span>
                </div>
                <input className="input" value={t.text} disabled={locked} maxLength={160} onChange={(e) => change(setText(tl, i, e.target.value))} />
                <div className="flex flex-wrap gap-1">
                  {t.text.split(/\s+/).filter((w) => cleanWord(w)).map((w, wi) => {
                    const on = t.highlight.some((h) => cleanWord(h) === cleanWord(w));
                    return (
                      <button key={wi} type="button" disabled={locked} onClick={() => change(toggleHighlight(tl, i, w))} className={`chip ${on ? "chip-on" : ""}`}>
                        {w}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </section>

          <StylePanel style={tl.style} disabled={locked} onChange={(style) => change({ ...tl, style })} />

          <section className="panel p-5 space-y-3">
            <div>
              <p className="label">Shots</p>
              <p className="text-xs muted mt-1">Swap the footage behind a shot, or slide which part of the clip it uses. Shot lengths stay matched to the text.</p>
            </div>
            <ol className="space-y-3">
              {tl.shots.map((s, i) => (
                <li key={s.id} className="flex gap-3 items-center">
                  <div className="relative w-24 shrink-0 aspect-video rounded-lg overflow-hidden bg-black">
                    {s.thumb_url && <img src={s.thumb_url} alt="" className="size-full object-cover" />}
                    {s.shows_person && <User className="absolute top-1 right-1 size-3 text-teal-glow" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm leading-snug line-clamp-2">
                      <span className="muted tabular-nums">{i + 1}. {s.start.toFixed(1)}–{s.end.toFixed(1)}s</span> {s.description}
                    </p>
                    <p className="text-[11px] muted mt-0.5 truncate">{s.clip_name} · uses {s.in_s.toFixed(1)}–{s.out_s.toFixed(1)}s · {s.why}</p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button type="button" title="Use earlier footage" disabled={locked} className="btn btn-ghost !p-2" onClick={() => change(nudgeShot(tl, i, -0.5, clipDurations[s.clip_id]), true)}>
                      <ChevronLeft className="size-4" />
                    </button>
                    <button type="button" title="Use later footage" disabled={locked} className="btn btn-ghost !p-2" onClick={() => change(nudgeShot(tl, i, 0.5, clipDurations[s.clip_id]), true)}>
                      <ChevronRight className="size-4" />
                    </button>
                    <button type="button" disabled={locked} className="btn btn-ghost !py-1.5 !px-3 text-xs" onClick={() => setSwapIdx(i)}>
                      <Repeat className="size-3.5" /> Swap
                    </button>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>

      {swapIdx != null && (
        <SwapDrawer
          clientId={draft.client_id}
          initialQuery={queryFor(tl, swapIdx)}
          shotLength={tl.shots[swapIdx].end - tl.shots[swapIdx].start}
          onClose={() => setSwapIdx(null)}
          onPick={(m) => {
            change(swapShot(tl, swapIdx, m), true);
            setSwapIdx(null);
          }}
        />
      )}
    </div>
  );
}

/** The text on screen while a shot plays makes a good starting search. */
function queryFor(tl: Timeline, i: number) {
  const s = tl.shots[i];
  const t = tl.texts.find((x) => s.start >= x.start - 0.01 && s.start < x.end);
  return t?.text ?? s.description;
}

function StylePanel({ style, onChange, disabled }: { style: TextStyle; onChange: (s: TextStyle) => void; disabled?: boolean }) {
  const set = <K extends keyof TextStyle>(k: K, v: TextStyle[K]) => onChange({ ...style, [k]: v });
  return (
    <section className="panel p-5 space-y-4">
      <p className="label">Text style</p>
      <div className="grid sm:grid-cols-2 gap-4">
        <label className="space-y-1.5 block">
          <span className="text-xs muted">Text colour</span>
          <input type="color" disabled={disabled} value={style.color} onChange={(e) => set("color", e.target.value)} className="h-9 w-full rounded-lg bg-transparent" />
        </label>
        <label className="space-y-1.5 block">
          <span className="text-xs muted">Highlight colour</span>
          <input type="color" disabled={disabled} value={style.highlight} onChange={(e) => set("highlight", e.target.value)} className="h-9 w-full rounded-lg bg-transparent" />
        </label>
        <label className="space-y-1.5 block">
          <span className="text-xs muted">Size · {style.size.toFixed(1)}</span>
          <input type="range" disabled={disabled} min={4} max={10} step={0.2} value={style.size} onChange={(e) => set("size", Number(e.target.value))} className="w-full accent-[#2ef2d6]" />
        </label>
        <label className="space-y-1.5 block">
          <span className="text-xs muted">Height on screen · {Math.round(style.position)}% from top</span>
          <input type="range" disabled={disabled} min={8} max={80} step={1} value={style.position} onChange={(e) => set("position", Number(e.target.value))} className="w-full accent-[#2ef2d6]" />
        </label>
        <div className="space-y-1.5">
          <span className="text-xs muted">Background</span>
          <div className="flex gap-2">
            {(["pill", "shadow"] as const).map((b) => (
              <button key={b} type="button" disabled={disabled} onClick={() => set("background", b)} className={`chip ${style.background === b ? "chip-on" : ""}`}>
                {b === "pill" ? "Dark pill" : "Shadow only"}
              </button>
            ))}
          </div>
        </div>
        <div className="space-y-1.5">
          <span className="text-xs muted">Animation</span>
          <div className="flex gap-2">
            {(["fade-slide", "fade", "none"] as const).map((a) => (
              <button key={a} type="button" disabled={disabled} onClick={() => set("animation", a)} className={`chip ${style.animation === a ? "chip-on" : ""}`}>
                {a === "fade-slide" ? "Slide up" : a === "fade" ? "Fade" : "None"}
              </button>
            ))}
          </div>
        </div>
      </div>
      <p className="text-[11px] muted">Text sits inside Instagram&apos;s safe zone between 8% and 80% from the top.</p>
    </section>
  );
}

function SwapDrawer({ clientId, initialQuery, shotLength, onPick, onClose }: { clientId: string; initialQuery: string; shotLength: number; onPick: (m: Moment) => void; onClose: () => void }) {
  const [q, setQ] = useState(initialQuery);
  const [results, setResults] = useState<Moment[] | null>(initialQuery.trim() ? null : []);
  const [err, setErr] = useState<string | null>(null);
  const search = useCallback(
    (query: string) =>
      api<{ moments: Moment[] }>(`/api/clients/${clientId}/search?q=${encodeURIComponent(query)}`)
        .then((r) => {
          setErr(null);
          setResults(r.moments);
        })
        .catch((e) => {
          setErr(e instanceof Error ? e.message : "Search failed");
          setResults([]);
        }),
    [clientId],
  );
  const run = (query: string) => {
    if (!query.trim()) return;
    setResults(null);
    search(query);
  };
  useEffect(() => {
    if (initialQuery.trim()) search(initialQuery);
  }, [search, initialQuery]);
  const sorted = useMemo(
    () => (results ?? []).slice().sort((a, b) => Number(b.quality_ok) - Number(a.quality_ok)),
    [results],
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex justify-end" onClick={onClose}>
      <div className="w-full max-w-3xl h-full overflow-y-auto bg-[var(--bg)] p-6 space-y-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <div>
            <p className="label">Swap footage</p>
            <p className="text-xs muted mt-1">Shot is {shotLength.toFixed(1)}s. Shorter moments are marked and will run past their end.</p>
          </div>
          <button onClick={onClose} className="btn btn-ghost !p-2" aria-label="Close"><X className="size-4" /></button>
        </div>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(q);
          }}
        >
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Describe the shot you want" />
          <button className="btn btn-primary"><Search className="size-4" /> Search</button>
        </form>
        {err && <p className="text-sm text-red-500">{err}</p>}
        {!results ? (
          <div className="grid sm:grid-cols-3 gap-4">{[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="h-44 rounded-2xl skeleton" />)}</div>
        ) : !sorted.length ? (
          <p className="muted text-sm">No matching moments. Try different words.</p>
        ) : (
          <div className="grid sm:grid-cols-3 gap-4">
            {sorted.map((m) => (
              <div key={m.id} className="relative">
                <MomentCard m={m} onOpen={onPick} />
                {m.end_s - m.start_s < shotLength - 0.05 && (
                  <span className="absolute top-2 left-1/2 -translate-x-1/2 chip !bg-amber-400/90 !text-black">Short</span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
