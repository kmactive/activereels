"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowUp, CheckCircle2, FileText, Film, Image as ImageIcon, Link2, Loader2, Music2, Paperclip, RotateCcw, Sparkles, Trash2, Wand2, X } from "lucide-react";
import { api } from "@/lib/api";
import { uploadFile } from "@/lib/upload";
import { ProfileEditor } from "@/components/ProfileEditor";
import type { BrandProfile } from "@/lib/brand";

type Msg = { id: number | string; role: "user" | "assistant"; content: string; source_ids?: string[] };
type Source = { id: string; kind: string; title: string | null; url: string | null; status: string; summary: string | null; error: string | null; preview_url: string | null; mime_type: string | null };
type Brain = { profile: BrandProfile; completeness: number; missing: string[]; messages: Msg[]; sources: Source[] };
type Pending = { key: string; file?: File; url?: string; name: string; state: "uploading" | "reading" | "ready" | "failed"; sourceId?: string; error?: string };

const URL_RE = /https?:\/\/[^\s<>"]+/g;

export default function BrainPage() {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<Brain | null>(null);
  const [clientName, setClientName] = useState("");
  const [text, setText] = useState("");
  const [pending, setPending] = useState<Pending[]>([]);
  const [thinking, setThinking] = useState(false);
  const [quick, setQuick] = useState<string[]>([]);
  const [drag, setDrag] = useState(false);
  const [tab, setTab] = useState<"strategy" | "examples">("strategy");
  const [error, setError] = useState("");
  const [saveState, setSaveState] = useState<"" | "saving" | "saved">("");
  const scroller = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const started = useRef(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(
    () =>
      api<Brain>(`/api/clients/${id}/brain`).then((d) => {
        setData(d);
        return d;
      }),
    [id],
  );

  const send = useCallback(
    async (msg: string, sourceIds: string[] = []) => {
      setThinking(true);
      setQuick([]);
      setError("");
      if (msg.trim() || sourceIds.length) setData((d) => (d ? { ...d, messages: [...d.messages, { id: `tmp${Date.now()}`, role: "user", content: msg || "(shared files)", source_ids: sourceIds }] } : d));
      try {
        const r = await api<{ reply: string; quick_replies: string[]; profile: BrandProfile; completeness: number }>(`/api/clients/${id}/brain/message`, { method: "POST", json: { text: msg, source_ids: sourceIds } });
        setQuick(r.quick_replies);
        await load();
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setThinking(false);
      }
    },
    [id, load],
  );

  useEffect(() => {
    api<{ client: { name: string } }>(`/api/clients/${id}`).then((d) => setClientName(d.client.name)).catch(() => {});
    load().then((d) => {
      if (!d.messages.length && !started.current) {
        started.current = true;
        send("");
      }
    });
  }, [id, load, send]);

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [data?.messages.length, thinking, pending.length]);

  const addFiles = (files: FileList | File[]) => {
    const list = [...files].slice(0, 10).map((f) => ({ key: `${f.name}-${f.size}-${Math.random()}`, file: f, name: f.name, state: "uploading" as const }));
    setPending((p) => [...p, ...list]);
    list.forEach(process);
  };

  const process = async (p: Pending) => {
    const set = (patch: Partial<Pending>) => setPending((all) => all.map((x) => (x.key === p.key ? { ...x, ...patch } : x)));
    try {
      let sourceId: string | undefined;
      if (p.file) {
        const slot = await uploadFile(id, p.file);
        sourceId = slot.sourceId ?? undefined;
        set({ state: "reading", sourceId });
        await api(`/api/clients/${id}/brain/sources`, { method: "POST", json: { source_id: sourceId } });
      } else if (p.url) {
        set({ state: "reading" });
        const r = await api<{ sourceId: string }>(`/api/clients/${id}/brain/sources`, { method: "POST", json: { url: p.url } });
        sourceId = r.sourceId;
      }
      set({ state: "ready", sourceId });
    } catch (e) {
      set({ state: "failed", error: (e as Error).message });
    }
    load();
  };

  const submit = async () => {
    const msg = text.trim();
    const links = msg.match(URL_RE) ?? [];
    const newLinks = links.filter((u) => !pending.some((p) => p.url === u));
    if (newLinks.length) {
      const items = newLinks.map((u) => ({ key: u, url: u, name: u.replace(/^https?:\/\//, "").slice(0, 50), state: "reading" as const }));
      setPending((p) => [...p, ...items]);
      setText(msg);
      await Promise.all(items.map(process));
    }
    // Wait for any uploads still being read so the AI can talk about them.
    const ready = await waitForPending();
    const ids = ready.filter((p) => p.state === "ready" && p.sourceId).map((p) => p.sourceId!);
    setPending([]);
    setText("");
    if (!msg && !ids.length) return;
    await send(msg, ids);
  };

  const waitForPending = () =>
    new Promise<Pending[]>((resolve) => {
      const check = () =>
        setPending((all) => {
          if (all.every((p) => p.state === "ready" || p.state === "failed")) resolve(all);
          else setTimeout(check, 700);
          return all;
        });
      check();
    });

  const updateProfile = (profile: BrandProfile) => {
    setData((d) => (d ? { ...d, profile } : d));
    setSaveState("saving");
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      const r = await api<{ completeness: number; missing: string[] }>(`/api/clients/${id}/brain`, { method: "PUT", json: { profile } });
      setData((d) => (d ? { ...d, completeness: r.completeness, missing: r.missing } : d));
      setSaveState("saved");
    }, 900);
  };

  const removeSource = async (sid: string) => {
    setData((d) => (d ? { ...d, sources: d.sources.filter((s) => s.id !== sid) } : d));
    await api(`/api/clients/${id}/brain/sources/${sid}`, { method: "DELETE" });
  };

  const restart = async () => {
    if (!confirm("Start the interview again? What it has learned stays.")) return;
    await api(`/api/clients/${id}/brain`, { method: "DELETE" });
    started.current = false;
    const d = await load();
    if (!d.messages.length) {
      started.current = true;
      send("Let's go through it again from the top.");
    }
  };

  if (!data) return <div className="grid lg:grid-cols-[1fr_420px] gap-6 pt-10"><div className="h-[70vh] rounded-3xl skeleton" /><div className="h-[70vh] rounded-3xl skeleton" /></div>;
  const busy = pending.some((p) => p.state === "uploading" || p.state === "reading");
  const sourceById = new Map(data.sources.map((s) => [s.id, s]));

  return (
    <div className="pt-4 space-y-6">
      <Link href={`/clients/${id}`} className="inline-flex items-center gap-1.5 text-sm muted hover:text-current"><ArrowLeft className="size-4" /> {clientName || "Library"}</Link>
      <section className="flex flex-wrap items-end justify-between gap-6">
        <div className="flex items-center gap-5">
          <Ring value={data.completeness} />
          <div>
            <p className="label">Brand Brain</p>
            <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight mt-1">Teach ActiveDesign {clientName ? `${clientName}'s` : "the"} strategy</h1>
            <p className="muted mt-1.5 text-sm max-w-xl">Answer a few questions and drop in anything that shows how you work: screenshots of Reels you love, links, example videos, strategy PDFs. Every Reel the app makes will follow it.</p>
          </div>
        </div>
        <Link href={`/clients/${id}/autopilot`} className={`btn btn-primary ${data.completeness < 40 ? "opacity-50" : ""}`} title={data.completeness < 40 ? "Answer a few more questions first" : ""}>
          <Wand2 className="size-4" /> Make my Reels
        </Link>
      </section>

      <div className="grid lg:grid-cols-[1fr_420px] gap-6 items-start">
        {/* Interview */}
        <div
          className={`panel flex flex-col h-[72vh] min-h-[520px] relative ${drag ? "shadow-glow" : ""}`}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files); }}
        >
          {drag && (
            <div className="absolute inset-3 z-10 rounded-2xl border-2 border-dashed border-teal-glow/70 bg-black/50 backdrop-blur-sm grid place-items-center text-center">
              <div><Paperclip className="size-7 mx-auto text-teal-glow" /><p className="mt-2 font-medium">Drop screenshots, PDFs, videos or music</p></div>
            </div>
          )}
          <div className="flex items-center justify-between px-5 py-3 border-b hairline">
            <div className="flex items-center gap-2 text-sm"><Sparkles className="size-4 text-teal-glow" /> The Activator</div>
            <button onClick={restart} className="text-xs muted hover:text-current inline-flex items-center gap-1"><RotateCcw className="size-3" /> Restart interview</button>
          </div>
          <div ref={scroller} className="flex-1 overflow-y-auto p-5 space-y-4">
            {data.messages.map((m) => (
              <div key={m.id} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                <div className={`max-w-[82%] space-y-2 ${m.role === "user" ? "items-end" : ""}`}>
                  {!!m.source_ids?.length && (
                    <div className="flex flex-wrap gap-1.5 justify-end">
                      {m.source_ids.map((sid) => sourceById.get(sid)).filter(Boolean).map((s) => <SourceChip key={s!.id} s={s!} />)}
                    </div>
                  )}
                  <div className={`rounded-2xl px-4 py-3 text-[15px] leading-relaxed whitespace-pre-wrap ${m.role === "user" ? "bg-teal-glow/15 rounded-br-md" : "panel-2 rounded-bl-md"}`}>{m.content}</div>
                </div>
              </div>
            ))}
            {thinking && (
              <div className="panel-2 rounded-2xl rounded-bl-md px-4 py-3 w-fit flex gap-1.5">
                {[0, 1, 2].map((i) => <span key={i} className="size-1.5 rounded-full bg-teal-glow animate-bounce" style={{ animationDelay: `${i * 120}ms` }} />)}
              </div>
            )}
            {error && <p className="text-sm text-rose-400">{error}</p>}
          </div>
          {!!quick.length && !thinking && (
            <div className="px-5 pb-2 flex flex-wrap gap-2">
              {quick.map((q) => <button key={q} onClick={() => send(q)} className="chip !py-1.5 !px-3 !text-[13px] hover:text-teal-glow transition-colors border hairline">{q}</button>)}
            </div>
          )}
          <div className="p-4 border-t hairline space-y-2">
            {!!pending.length && (
              <div className="flex flex-wrap gap-2">
                {pending.map((p) => (
                  <span key={p.key} className={`chip !py-1.5 ${p.state === "failed" ? "!text-rose-400" : ""}`} title={p.error}>
                    {p.state === "ready" ? <CheckCircle2 className="size-3.5 text-teal-glow" /> : p.state === "failed" ? <X className="size-3.5" /> : <Loader2 className="size-3.5 animate-spin" />}
                    <span className="max-w-40 truncate">{p.name}</span>
                    <span className="muted">{p.state === "uploading" ? "uploading" : p.state === "reading" ? "reading" : p.state === "failed" ? "failed" : ""}</span>
                    <button onClick={() => setPending((all) => all.filter((x) => x.key !== p.key))}><X className="size-3" /></button>
                  </span>
                ))}
              </div>
            )}
            <div className="flex items-end gap-2">
              <button onClick={() => fileInput.current?.click()} className="btn btn-ghost !p-3" title="Add screenshots, PDFs, videos or music"><Paperclip className="size-4" /></button>
              <input ref={fileInput} type="file" multiple hidden accept="image/*,application/pdf,video/mp4,video/quicktime,audio/*" onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = ""; }} />
              <textarea
                className="input !py-3 min-h-12 max-h-40 resize-none"
                rows={1}
                placeholder={busy ? "Reading your files…" : "Type your answer, or paste a link…"}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onPaste={(e) => { if (e.clipboardData.files.length) { e.preventDefault(); addFiles(e.clipboardData.files); } }}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); } }}
              />
              <button onClick={submit} disabled={thinking || (!text.trim() && !pending.length)} className="btn btn-primary !p-3" aria-label="Send"><ArrowUp className="size-4" /></button>
            </div>
            <p className="text-[11px] muted">Drag files in, paste a screenshot, or attach with the clip. PDFs, PNG/JPG, MP4/MOV up to 50 MB.</p>
          </div>
        </div>

        {/* What it knows */}
        <aside className="panel p-5 space-y-4 lg:sticky lg:top-4 max-h-[85vh] overflow-y-auto">
          <div className="flex items-center justify-between">
            <div className="flex gap-1 panel-2 p-1 rounded-full">
              {(["strategy", "examples"] as const).map((t) => (
                <button key={t} onClick={() => setTab(t)} className={`px-3.5 py-1.5 rounded-full text-sm transition-all ${tab === t ? "bg-teal-glow text-black" : "muted"}`}>
                  {t === "strategy" ? "Strategy" : `Examples (${data.sources.length})`}
                </button>
              ))}
            </div>
            <span className="text-xs muted">{saveState === "saving" ? "Saving…" : saveState === "saved" ? "Saved" : ""}</span>
          </div>
          {tab === "strategy" ? (
            <>
              {data.missing.length > 0 && <p className="text-xs muted">Still learning: {data.missing.join(", ")}</p>}
              <ProfileEditor profile={data.profile} onChange={updateProfile} />
            </>
          ) : (
            <div className="space-y-3">
              <button onClick={() => fileInput.current?.click()} className="w-full panel-2 border border-dashed hairline p-5 text-center hover:shadow-glow transition-all">
                <Paperclip className="size-5 mx-auto text-teal-glow" />
                <p className="text-sm mt-2 font-medium">Add examples</p>
                <p className="text-xs muted">Screenshots, Reels you love, strategy PDFs, music</p>
              </button>
              {data.sources.map((s) => (
                <div key={s.id} className="panel-2 p-3 flex gap-3">
                  <div className="size-14 shrink-0 rounded-lg overflow-hidden bg-black/30 grid place-items-center">
                    {s.kind === "image" && s.preview_url ? <img src={s.preview_url} alt="" className="size-full object-cover" /> : s.kind === "video" && s.preview_url ? <video src={s.preview_url} muted className="size-full object-cover" /> : <KindIcon kind={s.kind} />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium truncate">{s.title || s.url}</p>
                    <p className={`text-xs mt-0.5 line-clamp-3 ${s.status === "failed" ? "text-rose-400" : "muted"}`}>{s.status === "pending" ? "Reading…" : s.status === "failed" ? s.error : s.summary}</p>
                  </div>
                  <button onClick={() => removeSource(s.id)} className="muted hover:text-rose-400 self-start p-1"><Trash2 className="size-4" /></button>
                </div>
              ))}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function KindIcon({ kind }: { kind: string }) {
  const c = "size-5 text-teal-glow";
  if (kind === "pdf" || kind === "note") return <FileText className={c} />;
  if (kind === "video") return <Film className={c} />;
  if (kind === "image") return <ImageIcon className={c} />;
  if (kind === "audio") return <Music2 className={c} />;
  return <Link2 className={c} />;
}

function SourceChip({ s }: { s: Source }) {
  return (
    <span className="chip !py-1 !text-[var(--text)]">
      <KindIcon kind={s.kind} />
      <span className="max-w-36 truncate">{s.title || s.url}</span>
    </span>
  );
}

function Ring({ value }: { value: number }) {
  const r = 26;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative size-16 shrink-0">
      <svg viewBox="0 0 64 64" className="size-16 -rotate-90">
        <circle cx="32" cy="32" r={r} fill="none" stroke="var(--line)" strokeWidth="6" />
        <circle cx="32" cy="32" r={r} fill="none" stroke="#2ef2d6" strokeWidth="6" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - value / 100)} style={{ filter: "drop-shadow(0 0 6px rgb(46 242 214 / .6))", transition: "stroke-dashoffset .6s ease" }} />
      </svg>
      <span className="absolute inset-0 grid place-items-center text-sm font-semibold">{value}%</span>
    </div>
  );
}
