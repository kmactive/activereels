"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";
import type { Timeline, TextItem, TextStyle } from "@/lib/types";

/** Plays a draft timeline from low-res proxies inside a 9:16 phone frame, with the text burned on top. */
export function PhonePreview({ timeline, autoPlay = false }: { timeline: Timeline; autoPlay?: boolean }) {
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(autoPlay);
  const videos = useRef<(HTMLVideoElement | null)[]>([]);
  const raf = useRef<number>(0);
  const startedAt = useRef<{ wall: number; t: number }>({ wall: 0, t: 0 });
  const { shots, texts, duration, style } = timeline;
  const idx = Math.max(0, shots.findIndex((s) => t >= s.start && t < s.end));
  const current = shots[idx];

  // Keep the visible video in sync with the timeline clock.
  const sync = useCallback(
    (time: number, play: boolean) => {
      shots.forEach((s, i) => {
        const v = videos.current[i];
        if (!v) return;
        const active = time >= s.start && time < s.end;
        if (active) {
          const want = s.in_s + (time - s.start);
          if (Math.abs(v.currentTime - want) > 0.35) v.currentTime = want;
          if (play && v.paused) v.play().catch(() => {});
          if (!play && !v.paused) v.pause();
        } else {
          if (!v.paused) v.pause();
          // Pre-seek the next shot so the cut is clean.
          if (time < s.start && i === shots.findIndex((x) => x.start > time) && Math.abs(v.currentTime - s.in_s) > 0.2) v.currentTime = s.in_s;
        }
      });
    },
    [shots],
  );

  useEffect(() => {
    if (!playing) return;
    startedAt.current = { wall: performance.now(), t };
    const tick = () => {
      const now = startedAt.current.t + (performance.now() - startedAt.current.wall) / 1000;
      if (now >= duration) {
        setT(duration);
        setPlaying(false);
        sync(duration, false);
        return;
      }
      setT(now);
      sync(now, true);
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [playing]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!playing) sync(t, false);
  }, [t, playing, sync]);


  const toggle = () => {
    if (t >= duration - 0.05) setT(0);
    setPlaying((p) => !p);
  };
  const text = texts.find((x) => t >= x.start && t < x.end);

  return (
    <div className="space-y-3">
      <div className="relative mx-auto w-full max-w-[290px] aspect-[9/19.5] rounded-[2.6rem] p-2.5 bg-gradient-to-b from-zinc-700 to-zinc-900 shadow-[0_30px_80px_-20px_rgba(0,0,0,.6)] ring-1 ring-white/10">
        <div className="relative size-full rounded-[2.1rem] overflow-hidden bg-black" onClick={toggle}>
          <div className="absolute inset-0 overflow-hidden">
            {shots.map((s, i) => (
              <video
                key={s.id}
                ref={(el) => {
                  videos.current[i] = el;
                }}
                src={s.proxy_url ?? undefined}
                poster={s.thumb_url ?? undefined}
                muted
                playsInline
                preload="auto"
                className={`absolute inset-0 size-full object-cover ${i === idx ? "opacity-100" : "opacity-0"}`}
                onLoadedMetadata={(e) => (e.currentTarget.currentTime = s.in_s)}
              />
            ))}
          </div>
          <div className="absolute top-2 left-1/2 -translate-x-1/2 w-20 h-5 rounded-full bg-black z-10" />
          {text && <Caption key={text.id} item={text} style={style} />}
          {!playing && (
            <div className="absolute inset-0 grid place-items-center">
              <span className="size-14 rounded-full bg-black/40 backdrop-blur grid place-items-center ring-1 ring-white/20">
                {t >= duration - 0.05 ? <RotateCcw className="size-6 text-white" /> : <Play className="size-6 text-white ml-0.5" />}
              </span>
            </div>
          )}
          <div className="absolute bottom-3 left-4 right-4 h-1 rounded-full bg-white/20 overflow-hidden">
            <div className="h-full bg-teal-glow shadow-glow" style={{ width: `${(t / duration) * 100}%` }} />
          </div>
        </div>
      </div>
      <div className="flex items-center gap-3 max-w-[290px] mx-auto">
        <button onClick={toggle} className="btn btn-ghost !p-2">{playing ? <Pause className="size-4" /> : <Play className="size-4" />}</button>
        <input
          type="range"
          min={0}
          max={duration}
          step={0.05}
          value={t}
          onChange={(e) => {
            setPlaying(false);
            setT(Number(e.target.value));
          }}
          className="flex-1 accent-[#2ef2d6]"
        />
        <span className="text-xs muted tabular-nums w-14 text-right">{t.toFixed(1)}s / {duration}s</span>
      </div>
      {current && <p className="text-xs muted text-center">Shot {idx + 1}/{shots.length}</p>}
    </div>
  );
}

function Caption({ item, style }: { item: TextItem; style: TextStyle }) {
  const words = item.text.split(/(\s+)/);
  const hl = item.highlight.map((h) => h.toLowerCase().replace(/[^\p{L}\p{N}']/gu, ""));
  return (
    <div className="absolute inset-x-[7%] flex justify-center pointer-events-none" style={{ top: `${style.position}%` }}>
      <p
        className={`text-center font-extrabold leading-[1.15] tracking-tight ${style.animation === "fade-slide" ? "text-in-fade-slide" : style.animation === "fade" ? "text-in-fade" : ""} ${
          style.background === "pill" ? "bg-black/45 backdrop-blur-sm rounded-2xl px-3 py-2" : ""
        }`}
        style={{ color: style.color, fontSize: `calc(${style.size} * 2.9px)`, textShadow: "0 2px 12px rgba(0,0,0,.55)" }}
      >
        {words.map((w, i) => {
          const clean = w.toLowerCase().replace(/[^\p{L}\p{N}']/gu, "");
          const on = clean && hl.some((h) => h.split(/\s+/).includes(clean));
          return (
            <span key={i} style={on ? { color: style.highlight, textShadow: `0 0 18px ${style.highlight}88` } : undefined}>
              {w}
            </span>
          );
        })}
      </p>
    </div>
  );
}
