"use client";
import { useEffect, useRef } from "react";
import { cssFilter, styleFor } from "@/lib/edit";
import { fontFamily } from "@/lib/fontmap";
import type { Shot, TextItem, TextStyle, Timeline } from "@/lib/types";

type Props = {
  timeline: Timeline;
  t: number;
  playing: boolean;
  selectedText?: string | null;
  onTextPointerDown?: (id: string, e: React.PointerEvent) => void;
  onBackgroundClick?: () => void;
  className?: string;
};

/**
 * Renders a timeline at time `t`, the way the exported Reel will look: clip speed, crop/zoom,
 * motion, colour, transitions, captions with animation, original sound and music.
 * The parent owns the clock; this keeps the <video>/<audio> elements in step with it.
 */
export function ReelCanvas({ timeline, t, playing, selectedText, onTextPointerDown, onBackgroundClick, className = "relative" }: Props) {
  const { shots, texts, audio } = timeline;
  const videos = useRef<Record<string, HTMLVideoElement | null>>({});
  const audios = useRef<Record<string, HTMLAudioElement | null>>({});
  const idx = activeIndex(shots, t);
  const cur = shots[idx];
  const prev = idx > 0 ? shots[idx - 1] : null;
  const trans = cur && cur.transition.type !== "cut" && prev ? Math.min(1, (t - cur.start) / Math.max(0.05, cur.transition.dur)) : 1;
  const inTransition = trans < 1;

  // Sync media to the clock.
  useEffect(() => {
    shots.forEach((s, i) => {
      const v = videos.current[s.id];
      if (!v) return;
      const active = i === idx;
      v.playbackRate = s.speed;
      if (active) {
        const want = s.in_s + (t - s.start) * s.speed;
        if (Math.abs(v.currentTime - want) > 0.3) v.currentTime = want;
        v.muted = !(playing && s.volume > 0);
        v.volume = s.volume;
        if (playing && v.paused) v.play().catch(() => {});
        if (!playing && !v.paused) v.pause();
      } else {
        if (!v.paused) v.pause();
        v.muted = true;
        const next = i === idx + 1;
        const prevShot = i === idx - 1 && inTransition;
        if (next && Math.abs(v.currentTime - s.in_s) > 0.2) v.currentTime = s.in_s;
        if (prevShot && Math.abs(v.currentTime - s.out_s) > 0.3) v.currentTime = Math.max(s.in_s, s.out_s - 0.05);
      }
    });
    for (const a of audio) {
      const el = audios.current[a.id];
      if (!el) continue;
      const len = a.out_s - a.in_s;
      const local = t - a.start;
      const active = local >= 0 && local < len;
      if (active) {
        const want = a.in_s + local;
        if (Math.abs(el.currentTime - want) > 0.35) el.currentTime = want;
        const fin = a.fade_in > 0 ? Math.min(1, local / a.fade_in) : 1;
        const end = Math.min(len, timeline.duration - a.start);
        const fout = a.fade_out > 0 ? Math.min(1, Math.max(0, (end - local) / a.fade_out)) : 1;
        el.volume = Math.max(0, Math.min(1, a.volume * fin * fout));
        if (playing && el.paused) el.play().catch(() => {});
        if (!playing && !el.paused) el.pause();
      } else if (!el.paused) el.pause();
    }
  }, [t, playing, idx, shots, audio, inTransition, timeline.duration]);

  const active = texts.filter((x) => t >= x.start && t < x.end);

  return (
    <div className={`reel-canvas overflow-hidden select-none ${className}`} style={{ background: timeline.bg }} onPointerDown={(e) => { if (e.target === e.currentTarget) onBackgroundClick?.(); }}>
      {shots.map((s, i) => {
        const isCur = i === idx;
        const isPrev = inTransition && i === idx - 1;
        if (Math.abs(i - idx) > 2) return null; // keep only nearby clips mounted
        const { style, overlay } = shotLook(s, t, isCur ? trans : 1, isCur, isPrev);
        return (
          <div key={s.id} className="absolute inset-0 pointer-events-none" style={{ ...style, opacity: isCur || isPrev ? style.opacity ?? 1 : 0, zIndex: isCur ? 2 : 1 }}>
            <video
              ref={(el) => { videos.current[s.id] = el; }}
              src={s.proxy_url ?? undefined}
              poster={s.thumb_url ?? undefined}
              muted
              playsInline
              preload="auto"
              className="absolute inset-0 size-full object-cover"
              style={{ objectPosition: `${s.crop.x}% ${s.crop.y}%`, filter: cssFilter(s.color) + (style.extraFilter ?? "") }}
              onLoadedMetadata={(e) => { e.currentTarget.currentTime = s.in_s; }}
            />
            {overlay}
          </div>
        );
      })}
      {!shots.length && <div className="absolute inset-0 grid place-items-center text-white/40 text-sm">Empty timeline</div>}
      {active.map((x) => (
        <Caption key={x.id} item={x} style={styleFor(timeline, x)} t={t} selected={selectedText === x.id} onPointerDown={onTextPointerDown} />
      ))}
      {audio.map((a) => (
        <audio key={a.id} ref={(el) => { audios.current[a.id] = el; }} src={a.url ?? undefined} preload="auto" />
      ))}
    </div>
  );
}

export function activeIndex(shots: Shot[], t: number) {
  const i = shots.findIndex((s) => t >= s.start && t < s.end);
  return i >= 0 ? i : Math.max(0, shots.length - 1);
}

type Look = { style: React.CSSProperties & { extraFilter?: string }; overlay?: React.ReactNode };

function shotLook(s: Shot, t: number, p: number, isCur: boolean, isPrev: boolean): Look {
  const len = Math.max(0.05, s.end - s.start);
  const q = Math.min(1, Math.max(0, (t - s.start) / len));
  // Crop + motion (Ken Burns)
  let scale = s.crop.scale;
  let tx = 0;
  if (s.motion === "zoom-in") scale *= 1 + 0.15 * q;
  if (s.motion === "zoom-out") scale *= 1.15 - 0.15 * q;
  if (s.motion === "pan-left" || s.motion === "pan-right") {
    scale *= 1.12;
    tx = (s.motion === "pan-left" ? 1 : -1) * (4 - 8 * q);
  }
  const base: Look["style"] = { transformOrigin: `${s.crop.x}% ${s.crop.y}%`, transform: `scale(${scale}) translateX(${tx}%)` };
  if (isPrev) return { style: base };
  if (!isCur || p >= 1) return { style: base };
  const type = s.transition.type;
  switch (type) {
    case "fade": // through black
      return { style: { ...base, opacity: p }, overlay: <div className="absolute inset-0 bg-black" style={{ opacity: Math.max(0, 1 - p * 2) }} /> };
    case "dissolve":
      return { style: { ...base, opacity: p } };
    case "zoom":
      return { style: { ...base, opacity: Math.min(1, p * 1.6), transform: `scale(${scale * (1.3 - 0.3 * p)}) translateX(${tx}%)` } };
    case "slide-left":
      return { style: { ...base, transform: `translateX(${(1 - ease(p)) * 100}%) scale(${scale})` } };
    case "slide-up":
      return { style: { ...base, transform: `translateY(${(1 - ease(p)) * 100}%) scale(${scale})` } };
    case "flash":
      return { style: base, overlay: <div className="absolute inset-0 bg-white" style={{ opacity: 1 - p }} /> };
    case "blur":
      return { style: { ...base, opacity: Math.min(1, p * 1.4), extraFilter: ` blur(${(1 - p) * 14}px)` } };
    default:
      return { style: base };
  }
}
const ease = (x: number) => 1 - Math.pow(1 - x, 3);

function Caption({ item, style, t, selected, onPointerDown }: { item: TextItem; style: TextStyle; t: number; selected: boolean; onPointerDown?: (id: string, e: React.PointerEvent) => void }) {
  const local = t - item.start;
  let text = style.case === "upper" ? item.text.toUpperCase() : item.text;
  const anim = style.animation;
  if (anim === "typewriter") text = text.slice(0, Math.max(1, Math.floor(local * 28)));
  const tokens = text.split(/(\s+)/);
  const shownWords = anim === "word" ? Math.max(1, Math.floor(local / 0.22) + 1) : Infinity;
  const hl = item.highlight.map((h) => h.toLowerCase().replace(/[^\p{L}\p{N}']/gu, ""));
  const bg = `${style.bgColor}${Math.round(style.bgOpacity * 255).toString(16).padStart(2, "0")}`;
  const box: React.CSSProperties =
    style.background === "pill" ? { background: bg, borderRadius: "0.7em", padding: "0.28em 0.55em", backdropFilter: "blur(4px)" }
    : style.background === "box" ? { background: bg, borderRadius: "0.12em", padding: "0.22em 0.45em" }
    : {};
  const shadow = style.background === "none" ? "none" : style.background === "outline" ? "0 0 2px rgba(0,0,0,.9)" : "0 2px 12px rgba(0,0,0,.6)";
  const cls = anim === "fade-slide" ? "text-in-fade-slide" : anim === "fade" ? "text-in-fade" : anim === "pop" ? "text-in-pop" : "";
  let wordN = 0;
  return (
    <div
      className="absolute"
      style={{ left: `${style.x}%`, top: `${style.position}%`, transform: "translate(-50%, -50%)", width: "86%", display: "flex", justifyContent: style.align === "left" ? "flex-start" : style.align === "right" ? "flex-end" : "center", zIndex: 5 }}
    >
      <p
        key={item.id}
        onPointerDown={onPointerDown ? (e) => onPointerDown(item.id, e) : undefined}
        className={`${cls} leading-[1.15] tracking-tight whitespace-pre-wrap ${onPointerDown ? "cursor-move" : ""} ${selected ? "outline-2 outline-dashed outline-offset-4 outline-[#2ef2d6]" : ""}`}
        style={{
          ...box,
          fontFamily: fontFamily(style.font),
          fontWeight: style.weight,
          fontSize: `${style.size * 1.07}cqw`,
          color: style.color,
          textAlign: style.align,
          textShadow: shadow,
          WebkitTextStroke: style.background === "outline" ? `${Math.max(1, style.size * 0.12)}px ${style.bgColor}` : undefined,
          paintOrder: "stroke fill",
        }}
      >
        {tokens.map((w, i) => {
          if (/^\s+$/.test(w)) return w;
          wordN++;
          if (wordN > shownWords) return null;
          const clean = w.toLowerCase().replace(/[^\p{L}\p{N}']/gu, "");
          const on = clean && hl.some((h) => h.split(/\s+/).includes(clean));
          return (
            <span key={i} className={anim === "word" && wordN === Math.min(shownWords, 999) ? "text-in-pop inline-block" : undefined} style={on ? { color: style.highlight, textShadow: `0 0 18px ${style.highlight}88` } : undefined}>
              {w}
            </span>
          );
        })}
      </p>
    </div>
  );
}
