"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Brain, Check, Loader2, MessageSquareWarning, Minus, Plus, Sparkles, Wand2 } from "lucide-react";
import { api } from "@/lib/api";

type QDraft = { id: string; variant: string; label: string | null; status: string; review_status: string | null; shots: number; duration: number; thumb_url: string | null };
type QBrief = { id: string; hook: string; lines: string[]; pillar: string | null; angle: string | null; source: string; length_s: number; created_at: string; drafts: QDraft[] };
type Run = { id: string; status: string; requested: number; made: number; message: string | null; created_at: string };
type Data = { runs: Run[]; queue: QBrief[]; completeness: number; pillars: string[]; defaultLength: number };

export default function Autopilot() {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<Data | null>(null);
  const [count, setCount] = useState(3);
  const [length, setLength] = useState<number | null>(null);
  const [topic, setTopic] = useState("");
  const [error, setError] = useState("");
  const [starting, setStarting] = useState(false);
  const [filter, setFilter] = useState<"review" | "approved" | "all">("review");

  const load = useCallback(() => api<Data>(`/api/clients/${id}/autopilot`).then(setData).catch((e) => setError(e.message)), [id]);
  useEffect(() => {
    load();
  }, [load]);
  const running = data?.runs.find((r) => r.status === "running");
  useEffect(() => {
    if (!running) return;
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [running, load]);

  const start = async () => {
    setStarting(true);
    setError("");
    try {
      await api(`/api/clients/${id}/autopilot`, { method: "POST", json: { count, length_s: length ?? data?.defaultLength, topic } });
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setStarting(false);
    }
  };

  const review = async (draftId: string, status: "approved" | "needs_changes") => {
    const note = status === "needs_changes" ? prompt("What should be different next time? (This is remembered.)") : "";
    if (note === null) return;
    await api(`/api/drafts/${draftId}/review`, { method: "POST", json: { status, note } });
    load();
  };

  if (!data) return <div className="panel h-60 skeleton mt-10" />;
  const len = length ?? data.defaultLength;
  const queue = data.queue.filter((b) => {
    const approved = b.drafts.some((d) => d.review_status === "approved");
    return filter === "all" ? true : filter === "approved" ? approved : !approved;
  });

  return (
    <div className="pt-4 space-y-8">
      <Link href={`/clients/${id}`} className="inline-flex items-center gap-1.5 text-sm muted hover:text-current"><ArrowLeft className="size-4" /> Library</Link>
      <section>
        <p className="label">Autopilot</p>
        <h1 className="text-4xl font-semibold tracking-tight mt-2">Make Reels from your strategy</h1>
        <p className="muted mt-2 text-sm max-w-2xl">ActiveDesign picks the next content pillars, writes hooks in your voice, chooses footage, paces the cuts and styles the text. You just review.</p>
      </section>

      {data.completeness < 40 && (
        <Link href={`/clients/${id}/brain`} className="panel p-5 flex items-center gap-4 hover:shadow-glow transition-all">
          <Brain className="size-6 text-teal-glow shrink-0" />
          <div className="flex-1">
            <p className="font-medium">Teach the Brand Brain first ({data.completeness}% set up)</p>
            <p className="text-sm muted">A 5-minute chat so every Reel follows your strategy. Autopilot works without it, just more generic.</p>
          </div>
          <span className="btn btn-ghost">Start</span>
        </Link>
      )}

      <section className="panel p-6 grid md:grid-cols-[1fr_auto] gap-6 items-end">
        <div className="grid sm:grid-cols-3 gap-5">
          <div>
            <p className="label mb-2">How many Reels</p>
            <div className="flex items-center gap-3">
              <button className="btn btn-ghost !p-2.5" onClick={() => setCount((c) => Math.max(1, c - 1))}><Minus className="size-4" /></button>
              <span className="text-2xl font-semibold w-8 text-center">{count}</span>
              <button className="btn btn-ghost !p-2.5" onClick={() => setCount((c) => Math.min(6, c + 1))}><Plus className="size-4" /></button>
            </div>
          </div>
          <div>
            <p className="label mb-2">Length</p>
            <div className="flex gap-1.5">
              {[15, 30, 45].map((l) => <button key={l} onClick={() => setLength(l)} className={`chip ${len === l ? "chip-on" : ""}`}>{l}s</button>)}
            </div>
          </div>
          <div>
            <p className="label mb-2">Focus (optional)</p>
            <input className="input text-sm" placeholder="e.g. holiday sugar, new patients" value={topic} onChange={(e) => setTopic(e.target.value)} />
          </div>
        </div>
        <button onClick={start} disabled={!!running || starting} className="btn btn-primary !px-6 !py-3.5">
          {running || starting ? <Loader2 className="size-4 animate-spin" /> : <Wand2 className="size-4" />} Make {count} Reel{count > 1 ? "s" : ""}
        </button>
        {data.pillars.length > 0 && <p className="text-xs muted md:col-span-2">Rotating pillars: {data.pillars.join(" · ")}</p>}
        {error && <p className="text-sm text-rose-400 md:col-span-2">{error}</p>}
      </section>

      {running && (
        <section className="panel p-5 flex items-center gap-4">
          <Loader2 className="size-5 animate-spin text-teal-glow" />
          <div className="flex-1">
            <p className="font-medium">{running.message}</p>
            <div className="h-1.5 rounded-full bg-white/10 mt-2 overflow-hidden"><div className="h-full bg-teal-glow transition-all" style={{ width: `${Math.max(6, (running.made / running.requested) * 100)}%` }} /></div>
          </div>
          <span className="text-sm muted">{running.made}/{running.requested}</span>
        </section>
      )}
      {!running && data.runs[0]?.status === "failed" && <p className="text-sm text-rose-400">Last run: {data.runs[0].message}</p>}

      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <p className="label">Ready to review</p>
          <div className="flex gap-1.5">
            {(["review", "approved", "all"] as const).map((f) => <button key={f} onClick={() => setFilter(f)} className={`chip ${filter === f ? "chip-on" : ""}`}>{f === "review" ? "To review" : f === "approved" ? "Approved" : "All"}</button>)}
          </div>
        </div>
        {!queue.length && <p className="muted text-sm">{data.queue.length ? "All caught up. Nothing waiting for review." : "Nothing here yet. Press “Make Reels” and they’ll appear in a minute or two."}</p>}
        {queue.map((b) => (
          <div key={b.id} className="panel p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex gap-2 items-center flex-wrap">
                  {b.source === "autopilot" && <span className="chip chip-on !text-[11px]"><Sparkles className="size-3" /> Autopilot</span>}
                  {b.pillar && <span className="chip !text-[11px]">{b.pillar}</span>}
                  <span className="text-xs muted">{b.length_s}s</span>
                </div>
                <p className="text-lg font-semibold mt-2">{b.hook}</p>
                <p className="text-sm muted mt-1">{b.lines.join(" · ")}</p>
                {b.angle && <p className="text-xs muted mt-2 italic">Why: {b.angle}</p>}
              </div>
              <Link href={`/briefs/${b.id}`} className="btn btn-ghost text-sm">Compare all 3</Link>
            </div>
            <div className="grid grid-cols-3 gap-3">
              {b.drafts.map((d) => (
                <div key={d.id} className={`panel-2 overflow-hidden ${d.review_status === "approved" ? "ring-2 ring-teal-glow" : ""}`}>
                  <Link href={`/drafts/${d.id}`} className="block aspect-[9/16] max-h-64 w-full bg-black relative">
                    {d.thumb_url && <img src={d.thumb_url} alt="" className="absolute inset-0 size-full object-cover" />}
                    <span className="absolute bottom-2 left-2 chip !text-[11px] !bg-black/60 !text-white">{d.label}</span>
                  </Link>
                  <div className="p-2 flex gap-1.5">
                    <button onClick={() => review(d.id, "approved")} className={`btn !py-1.5 !px-2 flex-1 justify-center text-xs ${d.review_status === "approved" ? "btn-primary" : "btn-ghost"}`}><Check className="size-3.5" /> {d.review_status === "approved" ? "Approved" : "Approve"}</button>
                    <button onClick={() => review(d.id, "needs_changes")} title="Needs changes" className={`btn !py-1.5 !px-2 text-xs ${d.review_status === "needs_changes" ? "!text-amber-400" : "btn-ghost"}`}><MessageSquareWarning className="size-3.5" /></button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}
