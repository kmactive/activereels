import "server-only";
import { db } from "./supabase";
import { loadProfile } from "./brain";
import { writeIdeas } from "./ideas";
import { assembleDrafts } from "./assemble";
import type { Client } from "./types";

/**
 * Autopilot: plan a batch of Reels from the Brand Brain (pillar rotation, voice, hooks, CTA, rules),
 * then build three edited drafts for each, ready to review. No typing needed.
 */
export async function runAutopilot(runId: string) {
  const { data: run } = await db().from("autopilot_runs").select("*").eq("id", runId).single();
  if (!run || run.status !== "running") return;
  const update = (patch: Record<string, unknown>) => db().from("autopilot_runs").update(patch).eq("id", runId);
  try {
    const { data: client, error } = await db().from("clients").select("*").eq("id", run.client_id).single();
    if (error) throw error;
    const profile = await loadProfile(run.client_id);
    const opts = (run.plan ?? {}) as { length_s?: number; topic?: string; music?: boolean };
    const length_s = [15, 30, 45].includes(Number(opts.length_s)) ? Number(opts.length_s) : profile.editing?.default_length_s ?? 30;

    await update({ message: "Planning ideas from your strategy" });
    const ideas = await writeIdeas(client as Client, profile, { count: run.requested, topic: opts.topic, rotate: true });
    if (!ideas.length) throw new Error("Couldn't write ideas that follow the strategy. Try again.");
    await update({ plan: { ...opts, length_s, ideas } });

    let made = 0;
    for (const [i, idea] of ideas.entries()) {
      await update({ message: `Editing Reel ${i + 1} of ${ideas.length}: “${idea.hook}”` });
      try {
        const drafts = await assembleDrafts(client as Client, { hook: idea.hook, lines: idea.lines, length_s, music: opts.music !== false }, profile);
        if (!drafts.some((d) => d.timeline.shots.length)) continue;
        const { data: brief, error: bErr } = await db()
          .from("briefs")
          .insert({ client_id: run.client_id, hook: idea.hook, lines: idea.lines, length_s, music: opts.music !== false, aspect: "9:16", pillar: idea.pillar || null, source: "autopilot", angle: idea.angle, autopilot_run_id: runId })
          .select("id")
          .single();
        if (bErr) throw bErr;
        const { error: dErr } = await db()
          .from("drafts")
          .insert(drafts.map((d) => ({ brief_id: brief.id, client_id: run.client_id, variant: d.variant, label: d.label, timeline: d.timeline, review_status: "new" })));
        if (dErr) throw dErr;
        made++;
        await update({ made });
      } catch (e) {
        console.error("autopilot reel failed", e);
      }
    }
    await update({ status: made ? "done" : "failed", made, message: made ? `${made} Reel${made > 1 ? "s" : ""} ready to review` : "Couldn't build any Reels. Is the library indexed?", finished_at: new Date().toISOString() });
  } catch (e) {
    await update({ status: "failed", message: e instanceof Error ? e.message : String(e), finished_at: new Date().toISOString() });
  }
}
