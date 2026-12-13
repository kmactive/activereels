"use client";
import { useEffect, useRef, useState } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";
import { ReelCanvas, activeIndex } from "./ReelCanvas";
import type { Timeline } from "@/lib/types";

/** Plays a draft inside a 9:16 phone frame, exactly as edited. */
export function PhonePreview({ timeline, autoPlay = false }: { timeline: Timeline; autoPlay?: boolean }) {
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(autoPlay);
  const raf = useRef(0);
  const { duration, shots } = timeline;

  useEffect(() => {
    if (!playing) return;
    const wall = performance.now();
    const from = t >= duration - 0.05 ? 0 : t;
    const tick = () => {
      const now = from + (performance.now() - wall) / 1000;
      if (now >= duration) {
        setT(duration);
        setPlaying(false);
        return;
      }
      setT(now);
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [playing]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = () => {
    if (!playing && t >= duration - 0.05) setT(0);
    setPlaying((p) => !p);
  };

  return (
    <div className="space-y-3">
      <div className="relative mx-auto w-full max-w-[290px] aspect-[9/19.5] rounded-[2.6rem] p-2.5 bg-gradient-to-b from-zinc-700 to-zinc-900 shadow-[0_30px_80px_-20px_rgba(0,0,0,.6)] ring-1 ring-white/10">
        <div className="relative size-full rounded-[2.1rem] overflow-hidden bg-black" onClick={toggle}>
          <ReelCanvas timeline={timeline} t={Math.min(t, Math.max(0, duration - 0.01))} playing={playing} className="absolute inset-0" />
          <div className="absolute top-2 left-1/2 -translate-x-1/2 w-20 h-5 rounded-full bg-black z-10" />
          {!playing && (
            <div className="absolute inset-0 grid place-items-center z-10">
              <span className="size-14 rounded-full bg-black/40 backdrop-blur grid place-items-center ring-1 ring-white/20">
                {t >= duration - 0.05 ? <RotateCcw className="size-6 text-white" /> : <Play className="size-6 text-white ml-0.5" />}
              </span>
            </div>
          )}
          <div className="absolute bottom-3 left-4 right-4 h-1 rounded-full bg-white/20 overflow-hidden z-10">
            <div className="h-full bg-teal-glow shadow-glow" style={{ width: `${(t / (duration || 1)) * 100}%` }} />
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
        <span className="text-xs muted tabular-nums w-16 text-right">{t.toFixed(1)}s / {duration.toFixed(0)}s</span>
      </div>
      {shots.length > 0 && <p className="text-xs muted text-center">Shot {activeIndex(shots, t) + 1}/{shots.length}</p>}
    </div>
  );
}
