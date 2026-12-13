"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Brain, Clapperboard, Film, Search, Sparkles, Wand2, X } from "lucide-react";
import { api, fmtTime } from "@/lib/api";
import { IndexCard } from "@/components/IndexCard";
import { MomentCard, MomentModal } from "@/components/MomentCard";
import type { Brief, Client, Clip, IndexRun, Moment } from "@/lib/types";

const SUGGESTIONS = ["smiling at patient", "tongue scraper close-up", "talking to camera", "hands with dental tools", "calm office interior", "laughing"];

export default function ClientPage() {
  const { id } = useParams<{ id: string }>();
  const [client, setClient] = useState<Client | null>(null);
  const [run, setRun] = useState<IndexRun | null>(null);
  const [totalCost, setTotalCost] = useState(0);
  const [clips, setClips] = useState<Clip[] | null>(null);
  const [briefs, setBriefs] = useState<(Brief & { drafts: { id: string }[] })[]>([]);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Moment[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [open, setOpen] = useState<Moment | null>(null);
  const [clipOpen, setClipOpen] = useState<Clip | null>(null);
  const [folder, setFolder] = useState<string>("All");
  const [brain, setBrain] = useState<number | null>(null);

  const loadClient = useCallback(() => {
    api<{ client: Client; run: IndexRun | null; totalCost: number }>(`/api/clients/${id}`).then((d) => {
      setClient(d.client);
      setRun(d.run);
      setTotalCost(d.totalCost);
    });
  }, [id]);
  const loadClips = useCallback(() => {
    api<{ clips: Clip[] }>(`/api/clients/${id}/clips`).then((d) => setClips(d.clips));
  }, [id]);
  useEffect(() => {
    loadClient();
    loadClips();
    api<{ briefs: (Brief & { drafts: { id: string }[] })[] }>(`/api/clients/${id}/briefs`).then((d) => setBriefs(d.briefs)).catch(() => {});
    api<{ completeness: number }>(`/api/clients/${id}/brain`).then((d) => setBrain(d.completeness)).catch(() => {});
  }, [loadClient, loadClips, id]);

  const search = async (term: string) => {
    setQ(term);
    if (!term.trim()) return setResults(null);
    setSearching(true);
    try {
      const d = await api<{ moments: Moment[] }>(`/api/clients/${id}/search?q=${encodeURIComponent(term)}`);
      setResults(d.moments);
    } catch {
      setResults([]);
    } finally {
      setSearching(false);
    }
  };

  const folders = ["All", ...new Set((clips ?? []).map((c) => c.folder_path || "Top level"))];
  const shownClips = (clips ?? []).filter((c) => folder === "All" || (c.folder_path || "Top level") === folder);
  const indexed = (clips ?? []).filter((c) => c.status === "indexed").length;

  if (!client) return <div className="panel h-40 skeleton mt-6" />;

  return (
    <div className="space-y-8 pt-4">
      <Link href="/" className="inline-flex items-center gap-1.5 text-sm muted hover:text-current"><ArrowLeft className="size-4" /> Clients</Link>
      <section className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <p className="label">Footage library</p>
          <h1 className="text-4xl font-semibold tracking-tight mt-2">{client.name}</h1>
          <p className="muted mt-2 text-sm">{clips?.length ?? "…"} clips · {indexed} indexed</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={`/clients/${id}/brain`} className="btn btn-ghost"><Brain className="size-4" /> Brand Brain{brain != null ? ` · ${brain}%` : ""}</Link>
          <Link href={`/clients/${id}/new`} className={`btn btn-ghost ${indexed ? "" : "pointer-events-none opacity-40"}`}>
            <Sparkles className="size-4" /> Write my own
          </Link>
          <Link href={`/clients/${id}/autopilot`} className={`btn btn-primary ${indexed ? "" : "pointer-events-none opacity-40"}`}>
            <Wand2 className="size-4" /> Make Reels for me
          </Link>
        </div>
      </section>

      {brain != null && brain < 40 && (
        <Link href={`/clients/${id}/brain`} className="panel p-5 flex items-center gap-4 hover:shadow-glow transition-all">
          <div className="size-11 rounded-2xl bg-teal-glow/15 grid place-items-center shrink-0"><Brain className="size-5 text-teal-glow" /></div>
          <div className="flex-1">
            <p className="font-medium">Teach ActiveDesign {client.person_name || client.name}&apos;s strategy</p>
            <p className="text-sm muted">A short chat plus any screenshots, links or strategy PDFs. After that, Reels are planned and edited for you.</p>
          </div>
          <span className="btn btn-primary">Start onboarding</span>
        </Link>
      )}

      <IndexCard key={run?.id ?? "none"} clientId={id} clientName={client.person_name || client.name} initial={run} totalCost={totalCost} onProgress={() => { loadClips(); loadClient(); }} />

      {briefs.length > 0 && (
        <section className="space-y-3">
          <p className="label">Recent videos</p>
          <div className="flex gap-3 overflow-x-auto pb-1">
            {briefs.map((b) => (
              <Link key={b.id} href={`/briefs/${b.id}`} className="panel-2 shrink-0 w-64 p-4 hover:shadow-glow transition-all">
                <Clapperboard className="size-4 text-teal-glow" />
                <p className="text-sm font-medium mt-2 line-clamp-2">{b.hook}</p>
                <p className="text-xs muted mt-1">{b.length_s}s · {b.drafts?.length ?? 0} drafts</p>
              </Link>
            ))}
          </div>
        </section>
      )}

      <section className="space-y-4">
        <div className="relative">
          <Search className="size-5 muted absolute left-4 top-1/2 -translate-y-1/2" />
          <input
            className="input !py-4 !pl-12 !text-base !rounded-2xl"
            placeholder='Search moments: "smiling at patient", "tongue scraper close-up"…'
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && search(q)}
          />
          {q && (
            <button className="absolute right-4 top-1/2 -translate-y-1/2 muted" onClick={() => { setQ(""); setResults(null); }}>
              <X className="size-4" />
            </button>
          )}
        </div>
        {!results && (
          <div className="flex flex-wrap gap-2">
            {SUGGESTIONS.map((s) => (
              <button key={s} className="chip hover:text-teal-glow transition-colors" onClick={() => search(s)}>{s}</button>
            ))}
          </div>
        )}
      </section>

      {(results || searching) && (
        <section className="space-y-4">
          <p className="label">{searching ? "Searching…" : `${results?.length ?? 0} moments for “${q}”`}</p>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
            {searching && Array.from({ length: 8 }).map((_, i) => <div key={i} className="aspect-[4/3] rounded-2xl skeleton" />)}
            {!searching && results?.map((m) => <MomentCard key={m.id} m={m} onOpen={setOpen} />)}
          </div>
          {!searching && results?.length === 0 && <p className="muted text-sm">Nothing yet. Once clips are indexed, matching moments show up here.</p>}
        </section>
      )}

      {!results && !searching && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="label">Clips</p>
            <div className="flex flex-wrap gap-1.5">
              {folders.map((f) => (
                <button key={f} onClick={() => setFolder(f)} className={`chip ${folder === f ? "chip-on" : ""}`}>{f}</button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {clips === null && Array.from({ length: 10 }).map((_, i) => <div key={i} className="aspect-video rounded-2xl skeleton" />)}
            {shownClips.map((c) => (
              <button key={c.id} onClick={() => c.status === "indexed" && setClipOpen(c)} className="text-left group flex flex-col justify-start">
                <div className="relative aspect-video rounded-2xl overflow-hidden bg-[var(--panel-2)] border hairline group-hover:shadow-glow transition-all">
                  {c.thumb_url ? (
                    <img src={c.thumb_url} alt="" className="size-full object-cover" loading="lazy" />
                  ) : (
                    <div className="size-full grid place-items-center muted"><Film className="size-6 opacity-40" /></div>
                  )}
                  <span className={`absolute top-2 left-2 chip !bg-black/60 backdrop-blur ${c.status === "indexed" ? "!text-teal-glow" : c.status === "failed" ? "!text-rose-300" : "!text-white/80"}`}>
                    {c.status === "indexed" ? `${c.moment_count} moments` : c.status === "processing" ? "Watching…" : c.status}
                  </span>
                  {c.duration_s && <span className="absolute bottom-2 right-2 chip !bg-black/60 !text-white backdrop-blur">{fmtTime(Number(c.duration_s))}</span>}
                </div>
                <p className="text-xs mt-2 truncate">{c.name}</p>
                {c.error && c.status === "failed" && <p className="text-[11px] text-rose-400 line-clamp-2">{c.error}</p>}
              </button>
            ))}
          </div>
        </section>
      )}

      {open && <MomentModal m={open} onClose={() => setOpen(null)} />}
      {clipOpen && <ClipDrawer clientId={id} clip={clipOpen} onClose={() => setClipOpen(null)} onOpen={setOpen} />}
    </div>
  );
}

function ClipDrawer({ clientId, clip, onClose, onOpen }: { clientId: string; clip: Clip; onClose: () => void; onOpen: (m: Moment) => void }) {
  const [moments, setMoments] = useState<Moment[] | null>(null);
  useEffect(() => {
    api<{ moments: Moment[] }>(`/api/clients/${clientId}/search?clip=${clip.id}`).then((d) => setMoments(d.moments));
  }, [clientId, clip.id]);
  return (
    <div className="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm" onClick={onClose}>
      <aside className="absolute right-0 top-0 h-full w-full max-w-xl bg-[var(--bg)] border-l hairline overflow-y-auto p-6 space-y-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <div>
            <p className="label">{clip.folder_path}</p>
            <h2 className="text-xl font-semibold">{clip.name}</h2>
          </div>
          <button onClick={onClose} className="muted"><X className="size-5" /></button>
        </div>
        {clip.proxy_url && <video src={clip.proxy_url} controls playsInline className="w-full rounded-2xl bg-black aspect-video" />}
        <p className="label">{moments?.length ?? "…"} moments</p>
        <div className="grid grid-cols-2 gap-3">
          {moments?.map((m) => <MomentCard key={m.id} m={m} onOpen={onOpen} />)}
        </div>
      </aside>
    </div>
  );
}
