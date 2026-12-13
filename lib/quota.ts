import "server-only";
import { db } from "./supabase";
import type { ClipQuota } from "./types";

// Monthly cap on how many clips the indexer watches, across all clients.
// Keeps the free Vercel Sandbox allowance (about 5 CPU hours a month on Hobby) from running out mid-month.
// Set INDEX_MONTHLY_CLIP_LIMIT=0 to turn the cap off (for example after moving to Vercel Pro).
export function monthlyClipLimit(): number {
  const raw = process.env.INDEX_MONTHLY_CLIP_LIMIT;
  const n = raw === undefined || raw === "" ? 40 : Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** First moment of the current calendar month, UTC. */
export function monthStart(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

function nextMonthStart(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
}

/** Clips watched this month = one "describe_clip" AI call per clip. */
export async function clipQuota(): Promise<ClipQuota> {
  const limit = monthlyClipLimit();
  const resetsAt = nextMonthStart().toISOString();
  if (!limit) return { limit: 0, used: 0, remaining: null, resetsAt };
  const { count, error } = await db()
    .from("ai_calls")
    .select("id", { count: "exact", head: true })
    .eq("kind", "describe_clip")
    .gte("created_at", monthStart().toISOString());
  if (error) throw error;
  const used = count ?? 0;
  return { limit, used, remaining: Math.max(0, limit - used), resetsAt };
}

export function limitMessage(q: ClipQuota): string {
  const when = new Date(q.resetsAt).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
  return `Monthly limit reached: ${q.used} of ${q.limit} clips indexed this month. Indexing can continue on ${when}.`;
}
