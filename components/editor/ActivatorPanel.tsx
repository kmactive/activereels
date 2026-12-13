"use client";
import { useState } from "react";
import { ArrowUp, Loader2, Sparkles, X } from "lucide-react";
import { api } from "@/lib/api";
import type { Timeline } from "@/lib/types";

const IDEAS = ["Make it punchier and faster", "Add slow zoom-ins to every clip", "Make the hook bigger, all caps, yellow highlight", "Make it 15 seconds", "Give it a warm, soft look with fade transitions", "Swap clip 2 for a close-up of hands"];
type Msg = { role: "user" | "assistant"; text: string };

/** Ask for edits in plain English. Every change can be undone. */
export function ActivatorPanel({ draftId, tl, onApply, onClose, locked }: { draftId: string; tl: Timeline; onApply: (tl: Timeline) => void; onClose: () => void; locked: boolean }) {
  const [msgs, setMsgs] = useState<Msg[]>([{ role: "assistant", text: "Tell me what to change, like you'd tell an editor. I can restyle text, re-time, swap footage, add motion, transitions and colour." }]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async (instruction: string) => {
    if (!instruction.trim() || busy) return;
    setMsgs((m) => [...m, { role: "user", text: instruction }]);
    setText("");
    setBusy(true);
    try {
      const r = await api<{ reply: string; timeline: Timeline; changes: number }>(`/api/drafts/${draftId}/activator`, { method: "POST", json: { instruction, timeline: tl } });
      if (r.changes) onApply(r.timeline);
      setMsgs((m) => [...m, { role: "assistant", text: r.reply + (r.changes ? " (⌘Z to undo)" : "") }]);
    } catch (e) {
      setMsgs((m) => [...m, { role: "assistant", text: (e as Error).message }]);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="panel flex flex-col h-full min-h-0">
      <div className="flex items-center justify-between px-4 py-3 border-b hairline">
        <p className="text-sm font-medium flex items-center gap-2"><Sparkles className="size-4 text-teal-glow" /> Ask the Activator</p>
        <button onClick={onClose} className="muted hover:text-current"><X className="size-4" /></button>
      </div>
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {msgs.map((m, i) => <div key={i} className={`text-sm rounded-2xl px-3.5 py-2.5 max-w-[90%] ${m.role === "user" ? "ml-auto bg-teal-glow/15" : "panel-2"}`}>{m.text}</div>)}
        {busy && <div className="panel-2 rounded-2xl px-3.5 py-2.5 w-fit"><Loader2 className="size-4 animate-spin text-teal-glow" /></div>}
        {msgs.length === 1 && <div className="flex flex-wrap gap-1.5">{IDEAS.map((i) => <button key={i} disabled={locked} onClick={() => send(i)} className="chip !text-[12px] border hairline hover:text-teal-glow">{i}</button>)}</div>}
      </div>
      <form className="p-3 border-t hairline flex gap-2" onSubmit={(e) => { e.preventDefault(); send(text); }}>
        <input className="input" disabled={locked} value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. make captions pop in word by word" />
        <button className="btn btn-primary !p-3" disabled={busy || locked || !text.trim()}><ArrowUp className="size-4" /></button>
      </form>
    </div>
  );
}
