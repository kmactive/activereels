"use client";
import { createClient } from "@supabase/supabase-js";
import { api } from "./api";

let client: ReturnType<typeof createClient> | null = null;
function storage() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Uploads aren't set up yet (missing NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY).");
  client ??= createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return client.storage.from("media");
}

/** Send a file straight to storage with a one-time link from our server. */
export async function uploadFile(clientId: string, file: File, purpose: "brain" | "music" = "brain") {
  const type = file.type || guessType(file.name);
  const slot = await api<{ path: string; token: string; sourceId: string | null; kind: string }>(`/api/clients/${clientId}/brain/upload`, {
    method: "POST",
    json: { name: file.name, type, size: file.size, purpose },
  });
  const { error } = await storage().uploadToSignedUrl(slot.path, slot.token, file, { contentType: type });
  if (error) throw new Error(`Upload failed: ${error.message}`);
  return slot;
}

function guessType(name: string) {
  const ext = name.toLowerCase().split(".").pop();
  return (
    { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", heic: "image/heic", mp4: "video/mp4", mov: "video/quicktime", m4v: "video/mp4", mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav", aac: "audio/aac" } as Record<string, string>
  )[ext ?? ""] ?? "application/octet-stream";
}

/** Read an audio file's length in the browser. */
export function audioDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const a = new Audio();
    a.preload = "metadata";
    a.onloadedmetadata = () => {
      resolve(Number.isFinite(a.duration) ? a.duration : null);
      URL.revokeObjectURL(a.src);
    };
    a.onerror = () => resolve(null);
    a.src = URL.createObjectURL(file);
  });
}
