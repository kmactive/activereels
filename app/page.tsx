"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { FolderOpen, Plus, Sparkles, X } from "lucide-react";
import { api } from "@/lib/api";

type Row = { id: string; name: string; person_name: string | null; clip_count: number; indexed_count: number; moment_count: number };

const NAMMY_CONTEXT =
  "Biological / holistic dentist in San Francisco (\"SF Green Dentist\"). Oral health as the gateway to whole-body health and longevity. Audience: health-conscious biohackers; goal is growing followers. Content pillars: Mouth-Body, Biological Dentistry, Sustainability, Prevention, Sleep and Jaw, Lifestyle. Strongest angles: contrarian, insider truths about the dental industry, longevity habits.";

export default function Home() {
  const [clients, setClients] = useState<Row[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [hc, setHc] = useState<{ serviceAccountEmail: string | null } | null>(null);
  const load = () => api<{ clients: Row[] }>("/api/clients").then((d) => setClients(d.clients)).catch(() => setClients([]));
  useEffect(() => {
    load();
    fetch("/api/health").then((r) => r.json()).then(setHc);
  }, []);

  return (
    <div className="space-y-10 pt-6">
      <section className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <p className="label">Studio</p>
          <h1 className="text-4xl sm:text-5xl font-semibold tracking-tight mt-2">Clients</h1>
          <p className="muted mt-3 max-w-lg">Pick a client to browse their footage library, or start a new B-roll video.</p>
        </div>
        <button className="btn btn-primary" onClick={() => setAdding(true)}>
          <Plus className="size-4" /> Add client
        </button>
      </section>

      <section className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {clients === null && [0, 1, 2].map((i) => <div key={i} className="panel h-44 skeleton" />)}
        {clients?.map((c) => (
          <Link key={c.id} href={`/clients/${c.id}`} className="panel p-6 group hover:shadow-glow transition-all">
            <div className="flex items-start justify-between">
              <div className="size-12 rounded-2xl grid place-items-center bg-gradient-to-br from-teal-glow/30 to-teal-deep/10 text-lg font-semibold">
                {c.name.slice(0, 1)}
              </div>
              <span className="chip">{c.indexed_count === c.clip_count && c.clip_count ? "Library ready" : c.clip_count ? "Indexing" : "Not indexed"}</span>
            </div>
            <h2 className="text-xl font-semibold mt-5 tracking-tight">{c.name}</h2>
            <p className="muted text-sm mt-1">
              {c.indexed_count} of {c.clip_count} clips · {c.moment_count} moments
            </p>
          </Link>
        ))}
        {clients?.length === 0 && (
          <button onClick={() => setAdding(true)} className="panel p-6 text-left border-dashed hover:shadow-glow transition-all">
            <Sparkles className="size-6 text-teal-glow" />
            <h2 className="text-lg font-semibold mt-4">Add your first client</h2>
            <p className="muted text-sm mt-1">Paste their Google Drive footage folder and we&apos;ll watch every clip for you.</p>
          </button>
        )}
      </section>

      {adding && <AddClient onClose={() => setAdding(false)} onDone={load} saEmail={hc?.serviceAccountEmail ?? null} />}
    </div>
  );
}

function AddClient({ onClose, onDone, saEmail }: { onClose: () => void; onDone: () => void; saEmail: string | null }) {
  const [name, setName] = useState("Dr. Nammy Patel");
  const [folder, setFolder] = useState("https://drive.google.com/drive/folders/1DqvZ12C-9OwfsFW7_3WpDLf3zMHWeAnx");
  const [person, setPerson] = useState("Dr. Nammy");
  const [context, setContext] = useState(NAMMY_CONTEXT);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const { client } = await api<{ client: { id: string } }>("/api/clients", { method: "POST", json: { name, folder, person_name: person, context } });
      onDone();
      window.location.href = `/clients/${client.id}`;
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm grid place-items-center p-4" onClick={onClose}>
      <div className="panel w-full max-w-lg p-7 space-y-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-semibold">New client</h2>
          <button onClick={onClose} className="muted hover:text-current"><X className="size-5" /></button>
        </div>
        <Field label="Client name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Google Drive footage folder">
          <div className="relative">
            <FolderOpen className="size-4 muted absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input className="input !pl-10" value={folder} onChange={(e) => setFolder(e.target.value)} placeholder="https://drive.google.com/drive/folders/…" />
          </div>
          {saEmail && (
            <p className="text-xs muted mt-2">
              Share this folder with <span className="text-teal-deep dark:text-teal-glow select-all">{saEmail}</span> first.
            </p>
          )}
        </Field>
        <Field label="Who's on camera (we'll favour their face)"><input className="input" value={person} onChange={(e) => setPerson(e.target.value)} /></Field>
        <Field label="About the brand (helps the AI write and pick shots)">
          <textarea className="input min-h-28 text-sm" value={context} onChange={(e) => setContext(e.target.value)} />
        </Field>
        {error && <p className="text-sm text-rose-400">{error}</p>}
        <div className="flex justify-end gap-2">
          <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy || !name || !folder} onClick={save}>{busy ? "Checking folder…" : "Add client"}</button>
        </div>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-2">
      <span className="label">{label}</span>
      {children}
    </label>
  );
}
