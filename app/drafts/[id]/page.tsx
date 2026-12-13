"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft, Check, Copy, Loader2, Pause, Play, Plus, Redo2, RefreshCw, Scissors, Search, SkipBack, Sparkles, Trash2, Type, Undo2, ZoomIn, ZoomOut,
} from "lucide-react";
import { api } from "@/lib/api";
import { ReelCanvas } from "@/components/ReelCanvas";
import { TimelineView } from "@/components/editor/TimelineView";
import { Inspector, type Tab } from "@/components/editor/Inspector";
import { MediaDrawer } from "@/components/editor/MediaDrawer";
import { ActivatorPanel } from "@/components/editor/ActivatorPanel";
import type { MenuReq, Selection } from "@/components/editor/types";
import {
  addText, duplicateShot, insertShot, normalize, removeAudio, removeShot, removeText, setTextStyle, shotFromSource, splitAt, splitText, styleFor, swapShot, usedMomentIds, type SwapSource,
} from "@/lib/edit";
import type { Draft, Moment, Timeline } from "@/lib/types";

type Loaded = {
  draft: Draft & { client_id: string; briefs: { id: string; hook: string; pillar: string | null }; clients: { id: string; name: string } };
  clipDurations: Record<string, number | null>;
};

export default function Editor() {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<Loaded | null>(null);
  const [tl, setTl] = useState<Timeline | null>(null);
  const tlRef = useRef<Timeline | null>(null);
  const past = useRef<Timeline[]>([]);
  const future = useRef<Timeline[]>([]);
  const pending = useRef<Timeline | null>(null);
  const [hist, setHist] = useState({ past: 0, future: 0 });
  const syncHist = () => setHist({ past: past.current.length, future: future.current.length });
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [sel, setSel] = useState<Selection>(null);
  const [tab, setTab] = useState<Tab>("clip");
  const [zoom, setZoom] = useState(60);
  const [save, setSave] = useState<"" | "dirty" | "saving" | "saved" | "error">("");
  const [err, setErr] = useState("");
  const [drawer, setDrawer] = useState<{ mode: "replace" | "insert"; index: number } | null>(null);
  const [menu, setMenu] = useState<MenuReq | null>(null);
  const [activator, setActivator] = useState(false);
  const [regen, setRegen] = useState(false);
  const [review, setReview] = useState<string | undefined>();
  const stage = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api<Loaded>(`/api/drafts/${id}`)
      .then((d) => {
        const timeline = normalize(d.draft.timeline);
        setData(d);
        setTl(timeline);
        tlRef.current = timeline;
        setReview(d.draft.review_status);
      })
      .catch((e) => setErr(e.message));
  }, [id]);

  const locked = data?.draft.status === "exported";

  /** Every edit goes through here. history:false = live drag (snapshot taken by beginEdit). */
  const change = useCallback((next: Timeline, opts: { history?: boolean } = {}) => {
    const cur = tlRef.current;
    if (!cur || next === cur) return;
    if (opts.history === false) {
      if (pending.current) {
        past.current.push(pending.current);
        pending.current = null;
        future.current = [];
      }
    } else {
      past.current.push(cur);
      future.current = [];
    }
    if (past.current.length > 150) past.current.shift();
    tlRef.current = next;
    setTl(next);
    setSave("dirty");
    setHist({ past: past.current.length, future: future.current.length });
  }, []);
  const beginEdit = useCallback(() => {
    pending.current = tlRef.current;
  }, []);
  const undo = useCallback(() => {
    const prev = past.current.pop();
    if (!prev || !tlRef.current) return;
    future.current.push(tlRef.current);
    tlRef.current = prev;
    setTl(prev);
    setSave("dirty");
    syncHist();
  }, []);
  const redo = useCallback(() => {
    const next = future.current.pop();
    if (!next || !tlRef.current) return;
    past.current.push(tlRef.current);
    tlRef.current = next;
    setTl(next);
    setSave("dirty");
    syncHist();
  }, []);

  // Autosave shortly after edits stop.
  useEffect(() => {
    if (save !== "dirty" || locked) return;
    const h = setTimeout(async () => {
      setSave("saving");
      try {
        await api(`/api/drafts/${id}`, { method: "PATCH", json: { timeline: tlRef.current } });
        setSave((s) => (s === "saving" ? "saved" : s));
        setErr("");
      } catch (e) {
        setSave("error");
        setErr((e as Error).message);
      }
    }, 1200);
    return () => clearTimeout(h);
  }, [tl, save, id, locked]);
  useEffect(() => {
    if (save !== "dirty" && save !== "saving") return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [save]);

  // Playback clock.
  const raf = useRef(0);
  useEffect(() => {
    if (!playing || !tl) return;
    const wall = performance.now();
    const from = t >= tl.duration - 0.05 ? 0 : t;
    const tick = () => {
      const now = from + (performance.now() - wall) / 1000;
      const dur = tlRef.current?.duration ?? 0;
      if (now >= dur) {
        setT(dur);
        setPlaying(false);
        return;
      }
      setT(now);
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [playing]); // eslint-disable-line react-hooks/exhaustive-deps

  const seek = useCallback((x: number) => {
    setPlaying(false);
    setT(Math.max(0, Math.min(x, tlRef.current?.duration ?? 0)));
  }, []);

  // ---- actions on the selection ----
  const shotIndex = (s: Selection = sel) => (tl && s?.kind === "shot" ? tl.shots.findIndex((x) => x.id === s.id) : -1);
  const currentShot = () => {
    if (!tl) return -1;
    const i = shotIndex();
    return i >= 0 ? i : Math.max(0, tl.shots.findIndex((s) => t >= s.start && t < s.end));
  };
  const split = () => {
    if (!tl || locked) return;
    if (sel?.kind === "text") change(splitText(tl, sel.id, t));
    else change(splitAt(tl, t));
  };
  const remove = () => {
    if (!tl || !sel || locked) return;
    if (sel.kind === "shot") change(removeShot(tl, shotIndex()));
    if (sel.kind === "text") change(removeText(tl, sel.id));
    if (sel.kind === "audio") change(removeAudio(tl, sel.id));
    setSel(null);
  };
  const duplicate = () => {
    if (!tl || locked) return;
    if (sel?.kind === "text") {
      const x = tl.texts.find((i) => i.id === sel.id);
      if (x) change(addText({ ...tl, texts: tl.texts }, x.end, x.text, x.end - x.start));
    } else change(duplicateShot(tl, currentShot()));
  };
  const regenerate = async (i: number) => {
    if (!tl || !data || locked) return;
    const s = tl.shots[i];
    const cap = tl.texts.find((x) => s.start >= x.start - 0.01 && s.start < x.end);
    setRegen(true);
    try {
      const q = cap ? `${cap.text}. ${s.description}` : s.description;
      const r = await api<{ moments: Moment[] }>(`/api/clients/${data.draft.client_id}/search?q=${encodeURIComponent(q)}`);
      const used = new Set(usedMomentIds(tl));
      const pick = r.moments.find((m) => !used.has(m.id) && m.quality_ok !== false) ?? r.moments.find((m) => m.id !== s.moment_id);
      if (pick) change(swapShot(tl, i, { ...pick, thumb_path: (pick as Moment & { thumb_path?: string }).thumb_path ?? null }));
      else setErr("No other footage matches this moment yet.");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setRegen(false);
    }
  };
  const pick = (m: SwapSource) => {
    if (!tl || !drawer) return;
    if (drawer.mode === "replace") change(swapShot(tl, drawer.index, m));
    else {
      const next = insertShot(tl, drawer.index + 1, shotFromSource(m, 3));
      change(next);
      setSel({ kind: "shot", id: next.shots[drawer.index + 1].id });
    }
    setDrawer(null);
  };
  const addCaption = () => {
    if (!tl || locked) return;
    const next = addText(tl, t);
    change(next);
    const added = next.texts.find((x) => !tl.texts.some((y) => y.id === x.id));
    if (added) setSel({ kind: "text", id: added.id });
    setTab("text");
  };

  // Keyboard shortcuts.
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest("input,textarea,select,[contenteditable=true]")) return;
      const mod = e.metaKey || e.ctrlKey;
      if (e.code === "Space") { e.preventDefault(); setPlaying((p) => !p); }
      else if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
      else if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); }
      else if (mod && e.key.toLowerCase() === "d") { e.preventDefault(); duplicate(); }
      else if (e.key === "s" || e.key === "S") split();
      else if (e.key === "t" || e.key === "T") addCaption();
      else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); remove(); }
      else if (e.key === "ArrowLeft") seek(t - (e.shiftKey ? 1 : 1 / 30));
      else if (e.key === "ArrowRight") seek(t + (e.shiftKey ? 1 : 1 / 30));
      else if (e.key === "Escape") { setSel(null); setMenu(null); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });

  // Drag captions directly on the video.
  const textDrag = useRef<{ id: string; rect: DOMRect; base: Timeline } | null>(null);
  const onTextPointerDown = (tid: string, e: React.PointerEvent) => {
    e.stopPropagation();
    setSel({ kind: "text", id: tid });
    setTab("text");
    if (locked || !tl || !stage.current) return;
    beginEdit();
    textDrag.current = { id: tid, rect: stage.current.getBoundingClientRect(), base: tl };
  };
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = textDrag.current;
      if (!d) return;
      const x = ((e.clientX - d.rect.left) / d.rect.width) * 100;
      const y = ((e.clientY - d.rect.top) / d.rect.height) * 100;
      const snapX = Math.abs(x - 50) < 3 ? 50 : x;
      change(setTextStyle(d.base, d.id, { x: Math.round(Math.min(95, Math.max(5, snapX))), position: Math.round(Math.min(95, Math.max(3, y))) }), { history: false });
    };
    const up = () => (textDrag.current = null);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
  }, [change]);

  const runMenu = (key: string) => {
    const m = menu;
    setMenu(null);
    if (!m || !tl) return;
    const i = tl.shots.findIndex((s) => s.id === m.id);
    if (key === "regen") regenerate(i);
    else if (key === "search") setDrawer({ mode: "replace", index: i });
    else if (key === "add") setDrawer({ mode: "insert", index: i });
    else if (key === "split") split();
    else if (key === "dup") duplicate();
    else if (key === "delete") remove();
    else if (key === "edit") setTab("text");
    else if (key === "music") setTab("music");
    else if (key === "all") {
      const x = tl.texts.find((y) => y.id === m.id);
      if (x) change({ ...tl, style: styleFor(tl, x), texts: tl.texts.map((y) => ({ ...y, style: undefined })) });
    }
  };

  const setReviewStatus = async (status: "approved" | "needs_changes") => {
    const note = status === "needs_changes" ? prompt("What should be different next time? (This is remembered for future Reels.)") : "";
    if (note === null) return;
    await api(`/api/drafts/${id}/review`, { method: "POST", json: { status, note } });
    setReview(status);
  };

  if (err && !data) return <p className="pt-10 muted">{err}</p>;
  if (!data || !tl) return <div className="grid lg:grid-cols-[1fr_400px] gap-4 pt-6"><div className="h-[70vh] rounded-3xl skeleton" /><div className="h-[70vh] rounded-3xl skeleton" /></div>;
  const { draft, clipDurations } = data;
  const drawerShot = drawer ? tl.shots[drawer.index] : null;
  const selText = sel?.kind === "text" ? tl.texts.find((x) => x.id === sel.id) : null;

  return (
    <div className="relative left-1/2 -translate-x-1/2 w-[min(1680px,calc(100vw-1.5rem))] pt-3 space-y-3">
      {/* Header */}
      <div className="flex flex-wrap items-center gap-3">
        <Link href={`/briefs/${draft.brief_id}`} className="btn btn-ghost !p-2" title="All drafts"><ArrowLeft className="size-4" /></Link>
        <div className="min-w-0 flex-1">
          <p className="text-xs muted truncate">{draft.clients?.name} · Draft {draft.variant} · {draft.label}{draft.briefs?.pillar ? ` · ${draft.briefs.pillar}` : ""}</p>
          <h1 className="text-lg font-semibold truncate">{draft.briefs?.hook}</h1>
        </div>
        <div className="flex items-center gap-1">
          <button className="btn btn-ghost !p-2" onClick={undo} disabled={!hist.past || locked} title="Undo (⌘Z)"><Undo2 className="size-4" /></button>
          <button className="btn btn-ghost !p-2" onClick={redo} disabled={!hist.future || locked} title="Redo (⇧⌘Z)"><Redo2 className="size-4" /></button>
        </div>
        <span className={`text-xs w-24 text-right ${save === "error" ? "text-rose-400" : "muted"}`}>
          {save === "saving" ? "Saving…" : save === "saved" ? "All changes saved" : save === "dirty" ? "Editing…" : save === "error" ? "Not saved" : ""}
        </span>
        <button onClick={() => setActivator((a) => !a)} className={`btn ${activator ? "btn-primary" : "btn-ghost"}`}><Sparkles className="size-4" /> Ask the Activator</button>
        <button onClick={() => setReviewStatus("approved")} className={`btn ${review === "approved" ? "btn-primary" : "btn-ghost"}`}><Check className="size-4" /> {review === "approved" ? "Approved" : "Approve"}</button>
      </div>
      {err && <p className="text-sm text-rose-400">{err}</p>}
      {locked && <p className="panel p-3 text-sm">This draft was exported, so it&apos;s read-only. Make a new draft to change it.</p>}

      {/* Preview + inspector */}
      <div className="grid lg:grid-cols-[minmax(0,1fr)_400px] gap-3" style={{ height: "min(60vh, 660px)" }}>
        <div className="panel relative flex flex-col items-center justify-start pt-3 pb-14 bg-black/40 min-h-[420px] overflow-hidden" onPointerDown={() => setSel(null)}>
          <div ref={stage} className="relative aspect-[9/16] h-full max-w-full rounded-xl overflow-hidden shadow-2xl ring-1 ring-white/10" onPointerDown={(e) => e.stopPropagation()}>
            <ReelCanvas
              timeline={tl}
              t={Math.min(t, Math.max(0, tl.duration - 0.01))}
              playing={playing}
              selectedText={selText?.id}
              onTextPointerDown={onTextPointerDown}
              onBackgroundClick={() => { setSel(null); setPlaying((p) => !p); }}
              className="absolute inset-0"
            />
            {/* Safe-zone guide */}
            <div className="pointer-events-none absolute inset-x-0 top-0 h-[8%] bg-gradient-to-b from-black/30 to-transparent" />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[20%] bg-gradient-to-t from-black/30 to-transparent" />
          </div>
          <div className="absolute bottom-2 inset-x-0 flex items-center justify-center gap-2">
            <button className="btn btn-ghost !p-2" onClick={() => seek(0)} title="Back to start"><SkipBack className="size-4" /></button>
            <button className="btn btn-primary !p-2.5 !rounded-full" onClick={() => setPlaying((p) => !p)} title="Play / pause (Space)">{playing ? <Pause className="size-4" /> : <Play className="size-4 ml-0.5" />}</button>
            <span className="text-xs muted tabular-nums w-28">{fmt(t)} / {fmt(tl.duration)}</span>
          </div>
        </div>
        <div className="min-h-0">
          {activator ? (
            <ActivatorPanel draftId={id} tl={tl} locked={locked} onApply={(next) => change(next)} onClose={() => setActivator(false)} />
          ) : (
            <Inspector
              tab={tab}
              setTab={setTab}
              tl={tl}
              t={t}
              selection={sel}
              setSelection={setSel}
              change={change}
              locked={locked}
              clientId={draft.client_id}
              clipDurations={clipDurations}
              actions={{
                replace: (i) => setDrawer({ mode: "replace", index: i }),
                regenerate,
                addClip: () => setDrawer({ mode: "insert", index: currentShot() }),
                split,
                duplicate,
                remove,
                busy: regen,
              }}
            />
          )}
        </div>
      </div>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-1.5">
        <Tool icon={Scissors} label="Split" kbd="S" onClick={split} disabled={locked} />
        <Tool icon={Copy} label="Duplicate" kbd="⌘D" onClick={duplicate} disabled={locked} />
        <Tool icon={Trash2} label="Delete" kbd="⌫" onClick={remove} disabled={locked || !sel} />
        <span className="w-px h-6 bg-current opacity-10 mx-1" />
        <Tool icon={Type} label="Text" kbd="T" onClick={addCaption} disabled={locked} />
        <Tool icon={Plus} label="Clip" onClick={() => setDrawer({ mode: "insert", index: currentShot() })} disabled={locked} />
        <Tool icon={Search} label="Replace" onClick={() => setDrawer({ mode: "replace", index: currentShot() })} disabled={locked} />
        <Tool icon={RefreshCw} label={regen ? "Finding…" : "Regenerate"} onClick={() => regenerate(currentShot())} disabled={locked || regen} />
        <div className="ml-auto flex items-center gap-2">
          <ZoomOut className="size-4 muted" />
          <input type="range" min={12} max={240} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} className="w-32 accent-[#2ef2d6]" aria-label="Timeline zoom" />
          <ZoomIn className="size-4 muted" />
        </div>
      </div>

      <TimelineView
        tl={tl}
        t={t}
        zoom={zoom}
        selection={sel}
        locked={locked}
        clipDurations={clipDurations}
        onSeek={seek}
        onSelect={(s) => { setSel(s); if (s) setTab(s.kind === "shot" ? "clip" : s.kind === "text" ? "text" : "music"); }}
        change={change}
        beginEdit={beginEdit}
        onMenu={setMenu}
      />
      <p className="text-[11px] muted">Space play · S split · T add text · ⌫ delete · ⌘Z undo · ←/→ step a frame (⇧ for 1s) · Right-click any clip for more · Drag text on the video to move it</p>

      {menu && (
        <div className="fixed inset-0 z-50" onPointerDown={() => setMenu(null)} onContextMenu={(e) => { e.preventDefault(); setMenu(null); }}>
          <div className="absolute panel !rounded-xl p-1.5 w-60 shadow-2xl text-sm" style={{ left: Math.min(menu.x, window.innerWidth - 230), top: Math.min(menu.y, window.innerHeight - 300) }} onPointerDown={(e) => e.stopPropagation()}>
            {MENU[menu.kind].map(([key, label]) => (
              <button key={key} disabled={locked} className={`w-full text-left px-3 py-2 rounded-lg hover:bg-white/10 ${key === "delete" ? "text-rose-400" : ""}`} onClick={() => runMenu(key)}>
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {drawer && drawerShot !== undefined && (
        <MediaDrawer
          clientId={draft.client_id}
          mode={drawer.mode}
          initialQuery={drawerShot ? (tl.texts.find((x) => drawerShot.start >= x.start - 0.01 && drawerShot.start < x.end)?.text ?? drawerShot.description) : ""}
          shotLength={drawerShot ? drawerShot.end - drawerShot.start : 3}
          onPick={pick}
          onClose={() => setDrawer(null)}
        />
      )}

      <div className="flex justify-end">
        <button onClick={() => setReviewStatus("needs_changes")} className="text-xs muted hover:text-current underline underline-offset-4">Not right? Tell the app what to change next time</button>
      </div>
    </div>
  );
}

const MENU: Record<MenuReq["kind"], [string, string][]> = {
  shot: [["regen", "Regenerate (next best match)"], ["search", "Search the library…"], ["add", "Add clip after…"], ["split", "Split at playhead"], ["dup", "Duplicate"], ["delete", "Delete"]],
  text: [["edit", "Edit text & style"], ["split", "Split at playhead"], ["dup", "Duplicate"], ["all", "Use this style for all captions"], ["delete", "Delete"]],
  audio: [["music", "Volume & fades"], ["delete", "Remove"]],
};

const fmt = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;

function Tool({ icon: Icon, label, kbd, onClick, disabled }: { icon: React.ComponentType<{ className?: string }>; label: string; kbd?: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button onClick={onClick} disabled={disabled} className="btn btn-ghost !py-1.5 !px-3 text-sm disabled:opacity-40" title={kbd ? `${label} (${kbd})` : label}>
      <Icon className="size-4" /> {label}
    </button>
  );
}
