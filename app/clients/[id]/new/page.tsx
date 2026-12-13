"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowLeft, Loader2, Minus, Music2, Plus, Sparkles, Wand2 } from "lucide-react";
import { api } from "@/lib/api";
import type { Client } from "@/lib/types";

const FALLBACK_PILLARS = ["Mouth-Body", "Biological Dentistry", "Sustainability", "Prevention", "Sleep and Jaw", "Lifestyle"];
type Idea = { hook: string; lines: string[]; pillar: string };

const STEPS = ["Reading your brief", "Imagining each shot", "Searching the library", "Timing shots to text", "Building 3 drafts"];

export default function NewVideo() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [client, setClient] = useState<Client | null>(null);
  const [hook, setHook] = useState("");
  const [lines, setLines] = useState<string[]>(["", ""]);
  const [length, setLength] = useState(30);
  const [music, setMusic] = useState(true);
  const [pillar, setPillar] = useState<string | null>(null);
  const [topic, setTopic] = useState("");
  const [ideas, setIdeas] = useState<Idea[] | null>(null);
  const [ideasBusy, setIdeasBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(0);
  const [error, setError] = useState("");
  const [PILLARS, setPillars] = useState<string[]>(FALLBACK_PILLARS);

  useEffect(() => {
    api<{ client: Client }>(`/api/clients/${id}`).then((d) => setClient(d.client));
    // The client's own pillars and usual length, from the Brand Brain.
    api<{ profile: { pillars?: { name: string }[]; editing?: { default_length_s?: number } } }>(`/api/clients/${id}/brain`)
      .then((d) => {
        const names = (d.profile.pillars ?? []).map((p) => p.name).filter(Boolean);
        if (names.length) setPillars(names);
        const len = d.profile.editing?.default_length_s;
        if (len && [15, 30, 45].includes(len)) setLength(len);
      })
      .catch(() => {});
  }, [id]);
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), 2600);
    return () => clearInterval(t);
  }, [busy]);

  const suggest = async () => {
    setIdeasBusy(true);
    setError("");
    try {
      const d = await api<{ ideas: Idea[] }>(`/api/clients/${id}/hooks`, { method: "POST", json: { topic, pillar } });
      setIdeas(d.ideas);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setIdeasBusy(false);
    }
  };
  const applyIdea = (i: Idea) => {
    setHook(i.hook);
    setLines(i.lines.slice(0, 4));
    if (PILLARS.includes(i.pillar)) setPillar(i.pillar);
  };
  const create = async () => {
    setBusy(true);
    setStep(0);
    setError("");
    try {
      const { briefId } = await api<{ briefId: string }>(`/api/clients/${id}/briefs`, {
        method: "POST",
        json: { hook, lines: lines.filter((l) => l.trim()), length_s: length, music, pillar },
      });
      router.push(`/briefs/${briefId}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="pt-4 space-y-8">
      <Link href={`/clients/${id}`} className="inline-flex items-center gap-1.5 text-sm muted hover:text-current">
        <ArrowLeft className="size-4" /> {client?.name ?? "Library"}
      </Link>
      <div>
        <p className="label">New video</p>
        <h1 className="text-4xl font-semibold tracking-tight mt-2">What&apos;s the story?</h1>
        <p className="muted mt-2">Write a hook and a few lines of on-screen text. We&apos;ll find the footage and build three drafts.</p>
      </div>

      <div className="grid lg:grid-cols-[1fr_380px] gap-6 items-start">
        <div className="panel p-7 space-y-7">
          <div className="space-y-2">
            <span className="label">Hook</span>
            <textarea
              className="input !text-xl font-semibold min-h-20 leading-snug"
              placeholder="The dental industry is a money-making machine"
              value={hook}
              onChange={(e) => setHook(e.target.value)}
            />
          </div>
          <div className="space-y-3">
            <span className="label">On-screen text</span>
            {lines.map((l, i) => (
              <div key={i} className="flex gap-2 items-center">
                <span className="text-xs muted w-5 text-right">{i + 1}</span>
                <input className="input" placeholder={i === 0 ? "Here's what they don't tell you…" : "Next line"} value={l}
                  onChange={(e) => setLines(lines.map((x, j) => (j === i ? e.target.value : x)))} />
                {lines.length > 1 && (
                  <button className="muted hover:text-current p-1" onClick={() => setLines(lines.filter((_, j) => j !== i))}><Minus className="size-4" /></button>
                )}
              </div>
            ))}
            {lines.length < 4 && (
              <button className="text-sm text-teal-deep dark:text-teal-glow inline-flex items-center gap-1 ml-7" onClick={() => setLines([...lines, ""])}>
                <Plus className="size-4" /> Add line
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-8">
            <div className="space-y-2">
              <span className="label">Length</span>
              <div className="flex gap-1 panel-2 p-1 rounded-full">
                {[15, 30, 45].map((s) => (
                  <button key={s} onClick={() => setLength(s)} className={`px-4 py-1.5 rounded-full text-sm transition-all ${length === s ? "bg-teal-glow text-black shadow-glow" : "muted"}`}>
                    {s}s
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <span className="label">Format</span>
              <div className="flex gap-1 panel-2 p-1 rounded-full"><span className="px-4 py-1.5 rounded-full text-sm bg-teal-glow text-black">9:16 Reel</span></div>
            </div>
            <div className="space-y-2">
              <span className="label">Music</span>
              <button onClick={() => setMusic(!music)} className={`flex items-center gap-2 px-4 py-2 rounded-full text-sm transition-all ${music ? "bg-teal-glow/15 text-teal-glow" : "panel-2 muted"}`}>
                <Music2 className="size-4" /> {music ? "On" : "Off"}
              </button>
            </div>
          </div>
          {error && <p className="text-sm text-rose-400">{error}</p>}
          <div className="flex items-center justify-between gap-4 pt-2 border-t hairline">
            <p className="text-sm muted pt-4">{busy ? STEPS[step] + "…" : "Takes about 15 seconds."}</p>
            <button className="btn btn-primary mt-4 !px-6 !py-3" disabled={!hook.trim() || busy} onClick={create}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : <Wand2 className="size-4" />} {busy ? "Assembling" : "Build drafts"}
            </button>
          </div>
        </div>

        <aside className="panel p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Sparkles className="size-4 text-teal-glow" />
            <p className="font-medium">Need a hook?</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {PILLARS.map((p) => (
              <button key={p} onClick={() => setPillar(pillar === p ? null : p)} className={`chip ${pillar === p ? "chip-on" : ""}`}>{p}</button>
            ))}
          </div>
          <input className="input text-sm" placeholder="Topic (optional): e.g. fluoride, mouth taping" value={topic} onChange={(e) => setTopic(e.target.value)} />
          <button className="btn btn-ghost w-full justify-center" onClick={suggest} disabled={ideasBusy}>
            {ideasBusy ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />} Suggest 5 ideas
          </button>
          <div className="space-y-2">
            {ideas?.map((i, k) => (
              <button key={k} onClick={() => applyIdea(i)} className="w-full text-left panel-2 p-4 hover:shadow-glow transition-all">
                <p className="font-medium text-sm leading-snug">{i.hook}</p>
                <p className="text-xs muted mt-1.5 line-clamp-2">{i.lines.join(" · ")}</p>
              </button>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}
