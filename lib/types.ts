export type Client = {
  id: string;
  name: string;
  drive_folder_id: string;
  drive_folder_url: string | null;
  context: string | null;
  person_name: string | null;
  created_at: string;
};

export type ClipQuota = { limit: number; used: number; remaining: number | null; resetsAt: string };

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

export type TextItem = { id: string; text: string; start: number; end: number; highlight: string[] };

export type Shot = {
  id: string;
  moment_id: string;
  clip_id: string;
  clip_name: string;
  drive_file_id: string;
  in_s: number; // position inside the source clip
  out_s: number;
  start: number; // position on the timeline
  end: number;
  description: string;
  framing: string | null;
  shows_person: boolean;
  thumb_path: string | null;
  proxy_path: string | null;
  why: string;
  thumb_url?: string | null;
  proxy_url?: string | null;
};

export type Timeline = {
  duration: number;
  aspect: "9:16";
  music: boolean;
  texts: TextItem[];
  shots: Shot[];
  style: TextStyle;
};

export type TextStyle = {
  font: string;
  size: number; // % of frame width
  color: string;
  highlight: string;
  background: "shadow" | "pill";
  position: number; // % from top
  animation: "fade-slide" | "fade" | "none";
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
