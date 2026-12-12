"use client";
import { useCallback, useEffect, useState } from "react";
import { ChevronRight, Folder, FolderCheck, HardDrive, Loader2, Search, Users } from "lucide-react";
import { api } from "@/lib/api";

export type Connection = { id: string; email: string };
type F = { id: string; name: string; shared?: boolean };
type View = { kind: "mine"; trail: F[] } | { kind: "shared"; trail: F[] } | { kind: "search"; q: string };

/** Pick a footage folder from a connected Google account: browse My Drive, Shared with me, or search by name. */
export function DrivePicker({
  connections,
  connectionId,
  onConnection,
  value,
  onChange,
  connectHref,
}: {
  connections: Connection[];
  connectionId: string;
  onConnection: (id: string) => void;
  value: F | null;
  onChange: (f: F | null) => void;
  connectHref: string;
}) {
  const [view, setView] = useState<View>({ kind: "mine", trail: [] });
  const [folders, setFolders] = useState<F[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState("");

  const load = useCallback(
    (v: View) => {
      const p = new URLSearchParams({ connection: connectionId });
      if (v.kind === "search") p.set("q", v.q);
      else if (v.trail.length) p.set("parent", v.trail[v.trail.length - 1].id);
      else if (v.kind === "shared") p.set("shared", "1");
      return api<{ folders: F[] }>(`/api/google/folders?${p}`)
        .then((r) => {
          setErr(null);
          setFolders(r.folders);
        })
        .catch((e) => {
          setErr(e instanceof Error ? e.message : "Couldn't load folders");
          setFolders([]);
        });
    },
    [connectionId],
  );

  useEffect(() => {
    load(view);
  }, [load, view]);

  const go = (v: View) => {
    setFolders(null);
    setView(v);
  };
  const open = (f: F) => {
    if (view.kind === "search") go({ kind: "mine", trail: [f] });
    else go({ ...view, trail: [...view.trail, f] });
  };
  const here = view.kind !== "search" && view.trail.length ? view.trail[view.trail.length - 1] : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <select
          className="input !w-auto !py-2 text-sm"
          value={connectionId}
          onChange={(e) => {
            onChange(null);
            onConnection(e.target.value);
            go({ kind: "mine", trail: [] });
          }}
        >
          {connections.map((c) => (
            <option key={c.id} value={c.id}>{c.email}</option>
          ))}
        </select>
        <a href={connectHref} className="text-xs muted hover:text-current underline">Connect another Google account</a>
      </div>

      <div className="panel-2 p-3 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => go({ kind: "mine", trail: [] })} className={`chip ${view.kind === "mine" ? "chip-on" : ""}`}>
            <HardDrive className="size-3" /> My Drive
          </button>
          <button type="button" onClick={() => go({ kind: "shared", trail: [] })} className={`chip ${view.kind === "shared" ? "chip-on" : ""}`}>
            <Users className="size-3" /> Shared with me
          </button>
          <form
            className="flex-1 min-w-40 relative"
            onSubmit={(e) => {
              e.preventDefault();
              if (q.trim()) go({ kind: "search", q: q.trim() });
            }}
          >
            <Search className="size-3.5 muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input className="input !py-1.5 !pl-8 text-sm" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search folders by name" />
          </form>
        </div>

        {view.kind !== "search" && (
          <div className="flex flex-wrap items-center gap-1 text-xs muted">
            <button type="button" className="hover:text-current" onClick={() => go({ ...view, trail: [] })}>
              {view.kind === "mine" ? "My Drive" : "Shared with me"}
            </button>
            {view.trail.map((f, i) => (
              <span key={f.id} className="inline-flex items-center gap-1">
                <ChevronRight className="size-3" />
                <button type="button" className="hover:text-current" onClick={() => go({ ...view, trail: view.trail.slice(0, i + 1) })}>{f.name}</button>
              </span>
            ))}
          </div>
        )}

        <div className="max-h-56 overflow-y-auto -mx-1">
          {err && <p className="text-sm text-rose-400 px-1">{err}</p>}
          {folders === null ? (
            <div className="flex items-center gap-2 text-sm muted px-1 py-3"><Loader2 className="size-4 animate-spin" /> Loading folders…</div>
          ) : !folders.length && !err ? (
            <p className="text-sm muted px-1 py-3">No folders here.</p>
          ) : (
            folders.map((f) => (
              <div key={f.id} className={`flex items-center gap-2 rounded-lg px-1 py-1 ${value?.id === f.id ? "bg-[rgb(46_242_214/0.12)]" : "hover:bg-[var(--panel)]"}`}>
                <button type="button" className="flex-1 min-w-0 flex items-center gap-2 text-left text-sm py-1" onClick={() => open(f)} title="Open folder">
                  <Folder className="size-4 muted shrink-0" />
                  <span className="truncate">{f.name}</span>
                </button>
                <button type="button" className={`chip ${value?.id === f.id ? "chip-on" : ""}`} onClick={() => onChange(f)}>
                  {value?.id === f.id ? "Selected" : "Use"}
                </button>
              </div>
            ))
          )}
        </div>
        {here && (
          <button type="button" className={`btn ${value?.id === here.id ? "btn-primary" : "btn-ghost"} !py-1.5 !px-3 text-xs`} onClick={() => onChange(here)}>
            <FolderCheck className="size-3.5" /> {value?.id === here.id ? `Using “${here.name}”` : `Use “${here.name}”`}
          </button>
        )}
      </div>
      <p className="text-xs muted">
        We only read videos from the folder you choose (and its subfolders). Originals stay in Drive.
      </p>
    </div>
  );
}
