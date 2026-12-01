"use client";
import { useRef, useState } from "react";
import { User, AlertTriangle } from "lucide-react";
import { fmtTime } from "@/lib/api";
import type { Moment } from "@/lib/types";

/** Thumbnail that plays the moment from the proxy on hover. */
export function MomentCard({ m, onOpen, selected, compact }: { m: Moment; onOpen?: (m: Moment) => void; selected?: boolean; compact?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [hover, setHover] = useState(false);
  const enter = () => {
    setHover(true);
    const v = ref.current;
    if (!v || !m.proxy_url) return;
    v.currentTime = m.start_s;
    v.play().catch(() => {});
  };
  const leave = () => {
    setHover(false);
    ref.current?.pause();
  };
  return (
    <button
      onClick={() => onOpen?.(m)}
      onMouseEnter={enter}
      onMouseLeave={leave}
      className={`group flex flex-col justify-start text-left rounded-2xl overflow-hidden bg-[var(--panel)] border hairline transition-all hover:-translate-y-0.5 ${selected ? "shadow-glow" : "hover:shadow-glow"}`}
    >
      <div className="relative aspect-video bg-black">
        {m.thumb_url && <img src={m.thumb_url} alt="" className="absolute inset-0 size-full object-cover" loading="lazy" />}
        {m.proxy_url && (
          <video
            ref={ref}
            src={hover ? m.proxy_url : undefined}
            muted
            playsInline
            preload="none"
            className={`absolute inset-0 size-full object-cover transition-opacity ${hover ? "opacity-100" : "opacity-0"}`}
            onTimeUpdate={(e) => {
              if (e.currentTarget.currentTime >= m.end_s) e.currentTarget.currentTime = m.start_s;
            }}
          />
        )}
        <span className="absolute bottom-2 left-2 chip !bg-black/60 !text-white backdrop-blur">
          {fmtTime(m.start_s)}–{fmtTime(m.end_s)}
        </span>
        <div className="absolute top-2 right-2 flex gap-1">
          {m.shows_person && <span className="chip !bg-black/60 !text-teal-glow backdrop-blur"><User className="size-3" /></span>}
          {!m.quality_ok && <span className="chip !bg-black/60 !text-amber-300 backdrop-blur" title={m.quality_notes ?? ""}><AlertTriangle className="size-3" /></span>}
        </div>
        {m.similarity != null && (
          <span className="absolute top-2 left-2 chip !bg-black/60 !text-white backdrop-blur">{Math.round(m.similarity * 100)}%</span>
        )}
      </div>
      {!compact && (
        <div className="p-3.5 space-y-2">
          <p className="text-sm leading-snug line-clamp-2">{m.description}</p>
          <div className="flex flex-wrap gap-1">
            {m.framing && <span className="chip chip-on">{m.framing}</span>}
            {(m.tags || []).slice(0, 3).map((t) => <span key={t} className="chip">{t}</span>)}
          </div>
          {m.clip_name && <p className="text-[11px] muted">{m.clip_name}</p>}
        </div>
      )}
    </button>
  );
}

/** Larger looping preview of one moment. */
export function MomentModal({ m, onClose }: { m: Moment; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm grid place-items-center p-4" onClick={onClose}>
      <div className="panel w-full max-w-3xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
        {m.proxy_url ? (
          <video
            src={m.proxy_url}
            autoPlay
            controls
            playsInline
            className="w-full aspect-video bg-black"
            onLoadedMetadata={(e) => (e.currentTarget.currentTime = m.start_s)}
            onTimeUpdate={(e) => {
              if (e.currentTarget.currentTime >= m.end_s) e.currentTarget.currentTime = m.start_s;
            }}
          />
        ) : (
          <img src={m.thumb_url ?? ""} alt="" className="w-full aspect-video object-cover" />
        )}
        <div className="p-6 space-y-3">
          <p className="text-lg leading-snug">{m.description}</p>
          <div className="flex flex-wrap gap-1.5">
            <span className="chip chip-on">{fmtTime(m.start_s)}–{fmtTime(m.end_s)}</span>
            {m.framing && <span className="chip">{m.framing}</span>}
            {m.shows_person && <span className="chip chip-on">on camera</span>}
            {(m.tags || []).map((t) => <span key={t} className="chip">{t}</span>)}
          </div>
          {m.quality_notes && <p className="text-sm muted">Note: {m.quality_notes}</p>}
          {m.clip_name && <p className="text-xs muted">From {m.clip_name}</p>}
        </div>
      </div>
    </div>
  );
}
