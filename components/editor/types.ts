import type { Timeline } from "@/lib/types";

export type Selection = { kind: "shot" | "text" | "audio"; id: string } | null;
export type Change = (next: Timeline, opts?: { history?: boolean }) => void;
export type MenuReq = { kind: "shot" | "text" | "audio"; id: string; x: number; y: number };
