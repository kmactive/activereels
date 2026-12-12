"use client";
import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { FolderOpen, Plus, Sparkles, X } from "lucide-react";
import { api } from "@/lib/api";
import { DrivePicker, type Connection } from "@/components/DrivePicker";

type Row = { id: string; name: string; person_name: string | null; clip_count: number; indexed_count: number; moment_count: number };

export default function Page() {
  return (
    <Suspense>
      <Home />
    </Suspense>
  );
}

function Home() {
  const [clients, setClients] = useState<Row[] | null>(null);
  // Coming back from Google's sign-in reopens the "Add client" window with that account picked.
  const params = useSearchParams();
  const [returned] = useState(() => ({ connected: params.get("drive_connected"), error: params.get("drive_error") }));
  const [adding, setAdding] = useState(() => !!(returned.connected || returned.error));
  const [hc, setHc] = useState<{ serviceAccountEmail: string | null } | null>(null);
  const load = () => api<{ clients: Row[] }>("/api/clients").then((d) => setClients(d.clients)).catch(() => setClients([]));
  useEffect(() => {
    load();
    fetch("/api/health").then((r) => r.json()).then(setHc);
    if (returned.connected || returned.error) window.history.replaceState(null, "", "/");
  }, [returned]);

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
            <p className="muted text-sm mt-1">Connect Google Drive, pick their footage folder, and we&apos;ll watch every clip for you.</p>
          </button>
        )}
      </section>

      {adding && (
        <AddClient
          onClose={() => setAdding(false)}
          onDone={load}
          saEmail={hc?.serviceAccountEmail ?? null}
          connectedId={returned.connected}
          driveError={returned.error}
        />
      )}
    </div>
  );
}

function AddClient({
  onClose,
  onDone,
  saEmail,
  connectedId,
  driveError,
}: {
  onClose: () => void;
  onDone: () => void;
  saEmail: string | null;
  connectedId: string | null;
  driveError: string | null;
}) {
  const [name, setName] = useState("");
  const [person, setPerson] = useState("");
  const [context, setContext] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(driveError || "");
  const [conns, setConns] = useState<{ connections: Connection[]; oauthReady: boolean } | null>(null);
  const [connectionId, setConnectionId] = useState<string>(connectedId || "");
  const [picked, setPicked] = useState<{ id: string; name: string } | null>(null);
  const [link, setLink] = useState("");
  const [pasteLink, setPasteLink] = useState(false);

  useEffect(() => {
    api<{ connections: Connection[]; oauthReady: boolean }>("/api/google/connections")
      .then((d) => {
        setConns(d);
        setConnectionId((cur) => (cur && d.connections.some((c) => c.id === cur) ? cur : d.connections[0]?.id || ""));
      })
      .catch(() => setConns({ connections: [], oauthReady: false }));
  }, []);

  const useOAuth = !!conns?.oauthReady;
  const connectHref = "/api/google/connect?return=/";
  const folder = useOAuth && !pasteLink ? picked?.id || "" : link;

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const { client } = await api<{ client: { id: string } }>("/api/clients", {
        method: "POST",
        json: { name, folder, person_name: person, context, connection_id: useOAuth ? connectionId || null : null },
      });
      onDone();
      window.location.href = `/clients/${client.id}`;
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm grid place-items-center p-4 overflow-y-auto" onClick={onClose}>
      <div className="panel w-full max-w-lg p-7 space-y-5 my-8" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-semibold">New client</h2>
          <button onClick={onClose} className="muted hover:text-current"><X className="size-5" /></button>
        </div>
        <Field label="Client name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Dr. Nammy Patel" /></Field>

        <div className="space-y-2">
          <span className="label">Footage folder in Google Drive</span>
          {conns === null ? (
            <div className="h-11 rounded-xl skeleton" />
          ) : useOAuth && !conns.connections.length ? (
            <div className="panel-2 p-4 space-y-2">
              <p className="text-sm">Connect the Google account that has the client&apos;s footage. You&apos;ll pick the folder next.</p>
              <a href={connectHref} className="btn btn-primary">
                <FolderOpen className="size-4" /> Connect Google Drive
              </a>
            </div>
          ) : useOAuth && !pasteLink ? (
            <>
              <DrivePicker
                connections={conns.connections}
                connectionId={connectionId}
                onConnection={setConnectionId}
                value={picked}
                onChange={setPicked}
                connectHref={connectHref}
              />
              <button type="button" className="text-xs muted underline" onClick={() => setPasteLink(true)}>Paste a folder link instead</button>
            </>
          ) : (
            <>
              <div className="relative">
                <FolderOpen className="size-4 muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input className="input !pl-10" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://drive.google.com/drive/folders/…" />
              </div>
              {useOAuth ? (
                <p className="text-xs muted">The link must be a folder the selected Google account can open. <button type="button" className="underline" onClick={() => setPasteLink(false)}>Browse instead</button></p>
              ) : saEmail ? (
                <p className="text-xs muted">Share this folder with <span className="text-teal-deep dark:text-teal-glow select-all">{saEmail}</span> first.</p>
              ) : null}
            </>
          )}
        </div>

        <Field label="Who's on camera (we'll favour their face)"><input className="input" value={person} onChange={(e) => setPerson(e.target.value)} placeholder="Dr. Nammy" /></Field>
        <Field label="About the brand (helps the AI write and pick shots)">
          <textarea className="input min-h-28 text-sm" value={context} onChange={(e) => setContext(e.target.value)} placeholder="Who they are, who they talk to, content pillars, what's off-limits." />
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
