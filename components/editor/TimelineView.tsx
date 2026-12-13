"use client";
import { useEffect, useRef, useState } from "react";
import { Music2, Type, Film } from "lucide-react";
import { moveShot, retimeText, round, trimShot, updateAudio } from "@/lib/edit";
import type { Timeline } from "@/lib/types";
import type { Change, MenuReq, Selection } from "./types";

type Drag =
  | { kind: "seek" }
  | { kind: "trim"; index: number; edge: "start" | "end"; x0: number; base: Timeline }
  | { kind: "move-shot"; index: number; x0: number; base: Timeline }
  | { kind: "text"; id: string; mode: "move" | "start" | "end"; x0: number; base: Timeline }
  | { kind: "audio"; id: string; mode: "move" | "start" | "end"; x0: number; base: Timeline };

const LABEL_W = 44;
const SNAP_PX = 7;

/** CapCut-style multi-track timeline: captions, main video (magnetic), music. */
export function TimelineView({
  tl, t, zoom, selection, locked, clipDurations, onSeek, onSelect, change, beginEdit, onMenu,
}: {
  tl: Timeline;
  t: number;
  zoom: number; // px per second
  selection: Selection;
  locked: boolean;
  clipDurations: Record<string, number | null>;
  onSeek: (t: number) => void;
  onSelect: (s: Selection) => void;
  change: Change;
  beginEdit: () => void;
  onMenu: (m: MenuReq) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const width = Math.max(tl.duration * zoom + 160, 600);
  const pxToT = (clientX: number) => {
    const r = scroller.current!.getBoundingClientRect();
    return Math.max(0, Math.min(tl.duration, (clientX - r.left - LABEL_W + scroller.current!.scrollLeft) / zoom));
  };

  // Snap points: cuts, caption edges, playhead.
  const snap = (sec: number, skipId?: string) => {
    const pts = [0, tl.duration, t, ...tl.shots.flatMap((s) => [s.start, s.end]), ...tl.texts.filter((x) => x.id !== skipId).flatMap((x) => [x.start, x.end])];
    let best = sec;
    let bestD = SNAP_PX / zoom;
    for (const p of pts) if (Math.abs(p - sec) < bestD) [best, bestD] = [p, Math.abs(p - sec)];
    return round(best);
  };

  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      if (d.kind === "seek") return onSeek(pxToT(e.clientX));
      const dt = (e.clientX - d.x0) / zoom;
      if (d.kind === "trim") {
        const s = d.base.shots[d.index];
        // Snap the moving edge to the playhead.
        let delta = dt;
        const edgeT = (d.edge === "end" ? s.end : s.start) + dt;
        if (Math.abs(edgeT - t) * zoom < SNAP_PX) delta = t - (d.edge === "end" ? s.end : s.start);
        change(trimShot(d.base, d.index, d.edge, d.edge === "start" ? delta : delta, clipDurations[s.clip_id]), { history: false });
      } else if (d.kind === "move-shot") {
        const x = pxToT(e.clientX);
        let to = d.base.shots.findIndex((s) => x < (s.start + s.end) / 2);
        if (to < 0) to = d.base.shots.length;
        setDropAt(to);
      } else if (d.kind === "text") {
        const x = d.base.texts.find((i) => i.id === d.id)!;
        const len = x.end - x.start;
        if (d.mode === "move") {
          const s = snap(x.start + dt, d.id);
          const e2 = snap(x.end + dt, d.id);
          const start = Math.abs(s - (x.start + dt)) <= Math.abs(e2 - (x.end + dt)) ? s : e2 - len;
          change(retimeText(d.base, d.id, start, start + len), { history: false });
        } else if (d.mode === "start") change(retimeText(d.base, d.id, snap(x.start + dt, d.id), x.end), { history: false });
        else change(retimeText(d.base, d.id, x.start, snap(x.end + dt, d.id)), { history: false });
      } else if (d.kind === "audio") {
        const a = d.base.audio.find((i) => i.id === d.id)!;
        if (d.mode === "move") change(updateAudio(d.base, d.id, { start: round(Math.max(0, a.start + dt)) }), { history: false });
        else if (d.mode === "start") {
          const shift = Math.max(-a.in_s, Math.min(dt, a.out_s - a.in_s - 1));
          change(updateAudio(d.base, d.id, { start: round(Math.max(0, a.start + shift)), in_s: round(a.in_s + shift) }), { history: false });
        } else change(updateAudio(d.base, d.id, { out_s: round(Math.max(a.in_s + 1, a.out_s + dt)) }), { history: false });
      }
    };
    const up = () => {
      const d = drag.current;
      if (d?.kind === "move-shot" && dropAt != null) {
        const to = dropAt > d.index ? dropAt - 1 : dropAt;
        if (to !== d.index) change(moveShot(d.base, d.index, to), { history: false });
      }
      drag.current = null;
      setDropAt(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
  });

  const start = (d: Drag, e: React.PointerEvent) => {
    if (locked && d.kind !== "seek") return;
    e.stopPropagation();
    if (d.kind !== "seek") beginEdit();
    drag.current = d;
  };

  // Keep the playhead in view while playing.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const x = LABEL_W + t * zoom;
    if (x < el.scrollLeft + LABEL_W || x > el.scrollLeft + el.clientWidth - 40) el.scrollLeft = Math.max(0, x - el.clientWidth / 3);
  }, [t, zoom]);

  const step = zoom >= 80 ? 1 : zoom >= 30 ? 2 : 5;
  const isSel = (kind: string, id: string) => selection?.kind === kind && selection.id === id;

  return (
    <div ref={scroller} className="relative overflow-x-auto overflow-y-hidden panel-2 rounded-2xl select-none" style={{ touchAction: "none" }}>
      <div className="relative" style={{ width: width + LABEL_W }}>
        {/* Ruler */}
        <div className="h-7 relative border-b hairline cursor-pointer" style={{ marginLeft: LABEL_W }} onPointerDown={(e) => { start({ kind: "seek" }, e); onSeek(pxToT(e.clientX)); }}>
          {Array.from({ length: Math.ceil(tl.duration / step) + 2 }, (_, i) => i * step).map((s) => (
            <div key={s} className="absolute top-0 h-full" style={{ left: s * zoom }}>
              <div className="h-2 w-px bg-current opacity-30" />
              <span className="text-[10px] muted absolute top-2 left-1 tabular-nums">{s}s</span>
            </div>
          ))}
        </div>

        {/* Caption track */}
        <Track icon={<Type className="size-3.5" />} label="Text" height={34}>
          {tl.texts.map((x) => (
            <div
              key={x.id}
              className={`absolute top-1 bottom-1 rounded-lg text-[11px] font-medium px-2 flex items-center overflow-hidden whitespace-nowrap cursor-grab ${isSel("text", x.id) ? "ring-2 ring-white bg-amber-400 text-black" : "bg-amber-400/80 text-black"}`}
              style={{ left: x.start * zoom, width: Math.max(8, (x.end - x.start) * zoom) }}
              onPointerDown={(e) => { onSelect({ kind: "text", id: x.id }); start({ kind: "text", id: x.id, mode: "move", x0: e.clientX, base: tl }, e); }}
              onContextMenu={(e) => { e.preventDefault(); onSelect({ kind: "text", id: x.id }); onMenu({ kind: "text", id: x.id, x: e.clientX, y: e.clientY }); }}
              title={x.text}
            >
              <Handle side="left" onDown={(e) => start({ kind: "text", id: x.id, mode: "start", x0: e.clientX, base: tl }, e)} />
              <span className="truncate pointer-events-none">{x.text}</span>
              <Handle side="right" onDown={(e) => start({ kind: "text", id: x.id, mode: "end", x0: e.clientX, base: tl }, e)} />
            </div>
          ))}
        </Track>

        {/* Main video track (magnetic) */}
        <Track icon={<Film className="size-3.5" />} label="Video" height={64}>
          {tl.shots.map((s, i) => (
            <div
              key={s.id}
              className={`absolute top-1 bottom-1 rounded-lg overflow-hidden cursor-grab bg-zinc-800 ${isSel("shot", s.id) ? "ring-2 ring-teal-glow z-10" : "ring-1 ring-black/40"}`}
              style={{ left: s.start * zoom + 1, width: Math.max(6, (s.end - s.start) * zoom - 2), backgroundImage: s.thumb_url ? `url(${s.thumb_url})` : undefined, backgroundSize: "auto 100%", backgroundRepeat: "repeat-x" }}
              onPointerDown={(e) => { onSelect({ kind: "shot", id: s.id }); start({ kind: "move-shot", index: i, x0: e.clientX, base: tl }, e); }}
              onContextMenu={(e) => { e.preventDefault(); onSelect({ kind: "shot", id: s.id }); onMenu({ kind: "shot", id: s.id, x: e.clientX, y: e.clientY }); }}
              onDoubleClick={() => onSeek(s.start)}
              title={`${s.description}\n${s.clip_name}`}
            >
              <div className="absolute inset-x-0 bottom-0 px-1.5 py-0.5 text-[10px] text-white bg-gradient-to-t from-black/80 to-transparent flex gap-1 pointer-events-none">
                <span className="tabular-nums">{(s.end - s.start).toFixed(1)}s</span>
                {s.speed !== 1 && <span className="text-teal-glow">{s.speed}×</span>}
                {s.motion !== "none" && <span>↗</span>}
              </div>
              {s.transition.type !== "cut" && i > 0 && <span className="absolute top-0.5 left-0.5 size-3.5 rounded-sm bg-white/90 text-[8px] text-black grid place-items-center pointer-events-none">⧓</span>}
              <Handle side="left" strong onDown={(e) => start({ kind: "trim", index: i, edge: "start", x0: e.clientX, base: tl }, e)} />
              <Handle side="right" strong onDown={(e) => start({ kind: "trim", index: i, edge: "end", x0: e.clientX, base: tl }, e)} />
            </div>
          ))}
          {dropAt != null && <div className="absolute top-0 bottom-0 w-1 bg-teal-glow rounded shadow-glow z-20" style={{ left: (tl.shots[dropAt]?.start ?? tl.duration) * zoom - 2 }} />}
        </Track>

        {/* Music track */}
        <Track icon={<Music2 className="size-3.5" />} label="Music" height={34}>
          {tl.audio.map((a) => (
            <div
              key={a.id}
              className={`absolute top-1 bottom-1 rounded-lg text-[11px] px-2 flex items-center overflow-hidden whitespace-nowrap cursor-grab ${isSel("audio", a.id) ? "ring-2 ring-white bg-violet-500 text-white" : "bg-violet-500/70 text-white"}`}
              style={{ left: a.start * zoom, width: Math.max(10, Math.min(a.out_s - a.in_s, tl.duration + 30) * zoom) }}
              onPointerDown={(e) => { onSelect({ kind: "audio", id: a.id }); start({ kind: "audio", id: a.id, mode: "move", x0: e.clientX, base: tl }, e); }}
              onContextMenu={(e) => { e.preventDefault(); onSelect({ kind: "audio", id: a.id }); onMenu({ kind: "audio", id: a.id, x: e.clientX, y: e.clientY }); }}
            >
              <Handle side="left" onDown={(e) => start({ kind: "audio", id: a.id, mode: "start", x0: e.clientX, base: tl }, e)} />
              <span className="truncate pointer-events-none">♪ {a.name}</span>
              <Handle side="right" onDown={(e) => start({ kind: "audio", id: a.id, mode: "end", x0: e.clientX, base: tl }, e)} />
            </div>
          ))}
        </Track>

        {/* End of Reel shading + playhead */}
        <div className="absolute top-7 bottom-0 bg-black/30 pointer-events-none" style={{ left: LABEL_W + tl.duration * zoom, right: 0 }} />
        <div className="absolute top-0 bottom-0 w-0.5 bg-white z-30 pointer-events-none" style={{ left: LABEL_W + t * zoom }}>
          <div className="absolute -top-0.5 -left-[5px] size-3 rotate-45 bg-white" />
        </div>
      </div>
    </div>
  );
}

function Track({ icon, label, height, children }: { icon: React.ReactNode; label: string; height: number; children: React.ReactNode }) {
  return (
    <div className="flex border-b hairline last:border-b-0" style={{ height }}>
      <div className="sticky left-0 z-20 shrink-0 grid place-items-center muted bg-[var(--panel-2,rgba(0,0,0,.2))] backdrop-blur" style={{ width: LABEL_W }} title={label}>{icon}</div>
      <div className="relative flex-1">{children}</div>
    </div>
  );
}

function Handle({ side, onDown, strong }: { side: "left" | "right"; onDown: (e: React.PointerEvent) => void; strong?: boolean }) {
  return (
    <div
      onPointerDown={onDown}
      className={`absolute top-0 bottom-0 w-2 cursor-ew-resize z-10 ${side === "left" ? "left-0" : "right-0"} ${strong ? "bg-white/70 hover:bg-white" : "hover:bg-black/30"}`}
      style={strong ? { borderRadius: side === "left" ? "6px 0 0 6px" : "0 6px 6px 0" } : undefined}
    />
  );
}
