"use client";
import { useCallback, useEffect, useState } from "react";
import { Loader2, Search, X } from "lucide-react";
import { api } from "@/lib/api";
import type { SwapSource } from "@/lib/edit";
import type { Clip, Moment } from "@/lib/types";

/** Pick footage: AI search over moments, or browse every clip in the library. */
export function MediaDrawer({ clientId, mode, initialQuery, shotLength, onPick, onClose }: {
  clientId: string;
  mode: "replace" | "insert";
  initialQuery: string;
  shotLength: number;
  onPick: (m: SwapSource) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<"search" | "clips">("search");
  const [q, setQ] = useState(initialQuery);
  const [results, setResults] = useState<Moment[] | null>(initialQuery.trim() ? null : []);
  const [clips, setClips] = useState<Clip[] | null>(null);
  const [folder, setFolder] = useState("All");
  const [err, setErr] = useState("");
  const fetchResults = useCallback((query: string) =>
    api<{ moments: Moment[] }>(`/api/clients/${clientId}/search?q=${encodeURIComponent(query)}`)
      .then((r) => { setErr(""); setResults(r.moments); })
      .catch((e) => { setErr(e.message); setResults([]); }), [clientId]);
  const search = (query: string) => {
    if (!query.trim()) return setResults([]);
    setResults(null);
    fetchResults(query);
  };
  useEffect(() => { if (initialQuery.trim()) fetchResults(initialQuery); }, [fetchResults, initialQuery]);
  useEffect(() => {
    if (tab === "clips" && !clips) api<{ clips: Clip[] }>(`/api/clients/${clientId}/clips`).then((d) => setClips(d.clips.filter((c) => c.proxy_url))).catch(() => setClips([]));
  }, [tab, clips, clientId]);
  const folders = ["All", ...new Set((clips ?? []).map((c) => (c as Clip & { folder_path?: string }).folder_path || "Top level"))];

  const fromMoment = (m: Moment): SwapSource => ({ id: m.id, clip_id: m.clip_id, clip_name: m.clip_name, start_s: m.start_s, end_s: m.end_s, description: m.description, framing: m.framing, shows_person: m.shows_person, thumb_path: (m as Moment & { thumb_path?: string }).thumb_path ?? null, thumb_url: m.thumb_url, proxy_url: m.proxy_url });
  const fromClip = (c: Clip): SwapSource => ({ id: null, clip_id: c.id, clip_name: c.name, start_s: 0, end_s: c.duration_s ?? shotLength, description: c.name, framing: null, shows_person: false, thumb_url: c.thumb_url, proxy_url: c.proxy_url });

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex justify-end" onClick={onClose}>
      <div className="w-full max-w-3xl h-full overflow-y-auto bg-[var(--bg)] p-6 space-y-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <div>
            <p className="label">{mode === "replace" ? "Replace footage" : "Add a clip"}</p>
            <p className="text-xs muted mt-1">{mode === "replace" ? `Keeps the clip at ${shotLength.toFixed(1)}s.` : "Goes after the selected clip."} Search by what the camera sees, or browse every clip.</p>
          </div>
          <button onClick={onClose} className="btn btn-ghost !p-2" aria-label="Close"><X className="size-4" /></button>
        </div>
        <div className="flex gap-1 panel-2 p-1 rounded-full w-fit">
          {(["search", "clips"] as const).map((k) => <button key={k} onClick={() => setTab(k)} className={`px-4 py-1.5 rounded-full text-sm ${tab === k ? "bg-teal-glow text-black" : "muted"}`}>{k === "search" ? "Smart search" : "All clips"}</button>)}
        </div>
        {tab === "search" ? (
          <>
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); search(q); }}>
              <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder='e.g. "smiling with a patient", "close-up of hands"' autoFocus />
              <button className="btn btn-primary"><Search className="size-4" /> Search</button>
            </form>
            {err && <p className="text-sm text-rose-400">{err}</p>}
            {!results ? <Grid>{[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="aspect-[9/12] rounded-2xl skeleton" />)}</Grid> : !results.length ? <p className="muted text-sm">No matches yet. Try other words, or browse All clips.</p> : (
              <Grid>
                {results.map((m) => (
                  <Tile key={m.id} thumb={m.thumb_url} video={m.proxy_url} start={m.start_s} title={m.description} sub={`${m.clip_name ?? ""} · ${(m.end_s - m.start_s).toFixed(1)}s`} short={mode === "replace" && m.end_s - m.start_s < shotLength - 0.05} onClick={() => onPick(fromMoment(m))} />
                ))}
              </Grid>
            )}
          </>
        ) : !clips ? <div className="flex items-center gap-2 muted text-sm"><Loader2 className="size-4 animate-spin" /> Loading library…</div> : (
          <>
            <div className="flex flex-wrap gap-1.5">{folders.map((f) => <button key={f} onClick={() => setFolder(f)} className={`chip ${folder === f ? "chip-on" : ""}`}>{f}</button>)}</div>
            <Grid>
              {clips.filter((c) => folder === "All" || ((c as Clip & { folder_path?: string }).folder_path || "Top level") === folder).map((c) => (
                <Tile key={c.id} thumb={c.thumb_url} video={c.proxy_url} start={0} title={c.name} sub={`${(c.duration_s ?? 0).toFixed(1)}s`} onClick={() => onPick(fromClip(c))} />
              ))}
            </Grid>
          </>
        )}
      </div>
    </div>
  );
}

const Grid = ({ children }: { children: React.ReactNode }) => <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">{children}</div>;

function Tile({ thumb, video, start, title, sub, short, onClick }: { thumb?: string | null; video?: string | null; start: number; title: string; sub: string; short?: boolean; onClick: () => void }) {
  const [hover, setHover] = useState(false);
  return (
    <button type="button" onClick={onClick} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)} className="text-left panel-2 overflow-hidden hover:shadow-glow transition-all">
      <div className="relative aspect-[9/12] bg-black">
        {thumb && <img src={thumb} alt="" className="absolute inset-0 size-full object-cover" />}
        {hover && video && <video src={`${video}#t=${start}`} autoPlay muted loop playsInline className="absolute inset-0 size-full object-cover" />}
        {short && <span className="absolute top-2 left-2 chip !bg-amber-400/90 !text-black !text-[10px]">Short</span>}
      </div>
      <div className="p-2.5">
        <p className="text-xs leading-snug line-clamp-2">{title}</p>
        <p className="text-[10px] muted mt-0.5 truncate">{sub}</p>
      </div>
    </button>
  );
}
