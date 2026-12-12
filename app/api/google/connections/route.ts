import { db } from "@/lib/supabase";
import { env } from "@/lib/env";
import { fail, ok } from "@/lib/http";

/** Connected Google accounts (emails only, never tokens). */
export async function GET() {
  try {
    const { data, error } = await db().from("google_connections").select("id,email,created_at").order("created_at");
    if (error) throw error;
    return ok({ connections: data ?? [], oauthReady: env.hasGoogleOAuth() && !!env.appUrl() });
  } catch (e) {
    return fail(e);
  }
}
