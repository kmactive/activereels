"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowLeft, Check, Pencil, User } from "lucide-react";
import { api } from "@/lib/api";
import { PhonePreview } from "@/components/PhonePreview";
import type { Brief, Draft } from "@/lib/types";

export default function BriefPage() {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<{ brief: Brief & { clients: { id: string; name: string } }; drafts: Draft[] } | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  useEffect(() => {
    api<typeof data>(`/api/briefs/${id}`).then(setData);
  }, [id]);
  if (!data) return <div className="grid md:grid-cols-3 gap-6 pt-10">{[0, 1, 2].map((i) => <div key={i} className="h-[560px] rounded-3xl skeleton" />)}</div>;
  const { brief, drafts } = data;

  return (
    <div className="pt-4 space-y-8">
      <Link href={`/clients/${brief.client_id}`} className="inline-flex items-center gap-1.5 text-sm muted hover:text-current">
        <ArrowLeft className="size-4" /> {brief.clients?.name}
      </Link>
      <div className="max-w-3xl">
        <p className="label">3 drafts · {brief.length_s}s · 9:16{brief.music ? " · music on" : ""}</p>
        <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight mt-2 leading-tight">{brief.hook}</h1>
        <p className="muted mt-2">{brief.lines.join(" · ")}</p>
      </div>

      <div className="grid md:grid-cols-3 gap-6">
        {drafts.map((d) => (
          <div key={d.id} className={`panel p-5 space-y-5 transition-all ${pick === d.id ? "shadow-glow" : ""}`}>
            <div className="flex items-center justify-between">
              <div>
                <p className="label">Draft {d.variant}</p>
                <p className="font-medium">{d.label}</p>
              </div>
              <button onClick={() => setPick(d.id)} className={`btn ${pick === d.id ? "btn-primary" : "btn-ghost"} !py-1.5 !px-3 text-xs`}>
                {pick === d.id ? <><Check className="size-3.5" /> Picked</> : "Pick this"}
              </button>
            </div>
            {d.timeline.shots.length ? (
              <PhonePreview timeline={d.timeline} />
            ) : (
              <p className="muted text-sm">No matching footage yet. Index more clips and try again.</p>
            )}
            <ol className="space-y-2">
              {d.timeline.shots.map((s, i) => (
                <li key={s.id} className="flex gap-3 items-start">
                  <div className="relative w-16 shrink-0 aspect-video rounded-lg overflow-hidden bg-black">
                    {s.thumb_url && <img src={s.thumb_url} alt="" className="size-full object-cover" />}
                    {s.shows_person && <User className="absolute top-0.5 right-0.5 size-3 text-teal-glow" />}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs leading-snug line-clamp-2">
                      <span className="muted tabular-nums">{i + 1}. {s.start.toFixed(1)}s</span> {s.description}
                    </p>
                    <p className="text-[10px] muted mt-0.5 truncate">{s.why} · {s.clip_name}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        ))}
      </div>
      {pick && (
        <div className="panel p-5 flex flex-wrap items-center justify-between gap-4">
          <p className="text-sm">
            Nice pick. <span className="muted">Swap shots, edit the text and restyle it in the editor. 1080×1920 export arrives in the next slice.</span>
          </p>
          <Link href={`/drafts/${pick}`} className="btn btn-primary">
            <Pencil className="size-4" /> Open in editor
          </Link>
        </div>
      )}
    </div>
  );
}
