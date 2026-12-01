import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { env } from "./env";

let client: SupabaseClient | null = null;

export function db(): SupabaseClient {
  if (!client) {
    client = createClient(env.supabaseUrl(), env.supabaseServiceKey(), {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return client;
}

export const BUCKET = "media";

/** Sign many storage paths at once. Returns a path → url map. */
export async function signPaths(paths: (string | null | undefined)[], expiresIn = 60 * 60 * 6) {
  const unique = [...new Set(paths.filter((p): p is string => !!p))];
  const out: Record<string, string> = {};
  for (let i = 0; i < unique.length; i += 500) {
    const chunk = unique.slice(i, i + 500);
    const { data, error } = await db().storage.from(BUCKET).createSignedUrls(chunk, expiresIn);
    if (error) throw error;
    for (const row of data ?? []) if (row.path && row.signedUrl) out[row.path] = row.signedUrl;
  }
  return out;
}
