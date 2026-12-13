export type Client = {
  id: string;
  name: string;
  drive_folder_id: string;
  drive_folder_url: string | null;
  context: string | null;
  person_name: string | null;
  created_at: string;
};

export type IndexRun = {
  id: string;
  client_id: string;
  status: "queued" | "listing" | "running" | "done" | "failed" | "stopped";
  total_clips: number;
  done_clips: number;
  failed_clips: number;
  heartbeat_at: string | null;
  message: string | null;
  ai_calls: number;
  est_cost_usd: number;
  started_at: string;
  finished_at: string | null;
  eta_minutes?: number | null;
};

export type Clip = {
  id: string;
  name: string;
  folder_path: string | null;
  duration_s: number | null;
  width: number | null;
  height: number | null;
  status: string;
  error: string | null;
  thumb_url?: string | null;
  proxy_url?: string | null;
  moment_count?: number;
};

export type Moment = {
  id: string;
  clip_id: string;
  start_s: number;
  end_s: number;
  description: string;
  framing: string | null;
  tags: string[];
  shows_person: boolean;
  quality_ok: boolean;
  quality_notes: string | null;
  score: number | null;
  similarity?: number;
  thumb_url?: string | null;
  proxy_url?: string | null;
  clip_name?: string;
};

export type TextAnimation = "fade-slide" | "fade" | "pop" | "typewriter" | "word" | "none";
export type TextBackground = "pill" | "shadow" | "box" | "outline" | "none";

export type TextStyle = {
  font: string;
  size: number; // roughly % of frame width per line height unit (4–14)
  weight: number; // 400–900
  color: string;
  highlight: string;
  background: TextBackground;
  bgColor: string;
  bgOpacity: number; // 0–1
  position: number; // % from top (centre of the text box)
  x: number; // % from left (centre of the text box)
  align: "left" | "center" | "right";
  animation: TextAnimation;
  case: "none" | "upper";
};

export type TextItem = {
  id: string;
  text: string;
  start: number;
  end: number;
  highlight: string[];
  style?: Partial<TextStyle>; // overrides the timeline's default style for this caption
};

export type Transition = { type: "cut" | "fade" | "dissolve" | "zoom" | "slide-left" | "slide-up" | "flash" | "blur"; dur: number };
export type Motion = "none" | "zoom-in" | "zoom-out" | "pan-left" | "pan-right";
export type ColorAdjust = { brightness: number; contrast: number; saturation: number; warmth: number }; // −100…100

/** One clip on the main (magnetic) video track. Timeline position is derived from order, in/out and speed. */
export type Shot = {
  id: string;
  moment_id: string | null; // null when picked straight from a library clip
  clip_id: string;
  clip_name: string;
  drive_file_id: string;
  in_s: number; // position inside the source clip
  out_s: number;
  start: number; // position on the timeline (derived)
  end: number;
  speed: number; // 0.25–4
  volume: number; // 0–1 original clip sound
  crop: { scale: number; x: number; y: number }; // zoom 1–3, focus point 0–100 %
  motion: Motion;
  color: ColorAdjust;
  transition: Transition; // how this clip enters
  description: string;
  framing: string | null;
  shows_person: boolean;
  thumb_path: string | null;
  proxy_path: string | null;
  why: string;
  thumb_url?: string | null;
  proxy_url?: string | null;
};

/** A music / sound item on the audio track. */
export type AudioItem = {
  id: string;
  audio_id: string;
  name: string;
  storage_path: string;
  start: number; // timeline position
  in_s: number; // position in the track
  out_s: number;
  volume: number; // 0–1
  fade_in: number;
  fade_out: number;
  url?: string | null;
};

export type Timeline = {
  version: 2;
  duration: number;
  aspect: "9:16";
  music: boolean;
  texts: TextItem[];
  shots: Shot[];
  audio: AudioItem[];
  style: TextStyle; // default caption style
  bg: string;
};

// Lives in edit.ts so the pure helpers can be unit-tested without a bundler.
export { DEFAULT_STYLE } from "./edit";

export type Draft = {
  id: string;
  brief_id: string;
  variant: string;
  label: string | null;
  timeline: Timeline;
  status: "draft" | "exported";
  review_status?: "new" | "approved" | "needs_changes";
  created_at: string;
};

export type Brief = {
  id: string;
  client_id: string;
  hook: string;
  lines: string[];
  length_s: number;
  aspect: string;
  music: boolean;
  pillar: string | null;
  created_at: string;
};
