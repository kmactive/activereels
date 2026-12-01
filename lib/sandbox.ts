import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import { Sandbox } from "@vercel/sandbox";
import { env } from "./env";
import { db } from "./supabase";

const WORKDIR = "/vercel/sandbox/indexer";

/** Start (or restart) a background indexer for a run. Returns the sandbox name. */
export async function launchIndexer(runId: string): Promise<string> {
  const [script, pkg] = await Promise.all([
    fs.readFile(path.join(process.cwd(), "worker/indexer.mjs"), "utf8"),
    fs.readFile(path.join(process.cwd(), "worker/package.json"), "utf8"),
  ]);
  const secrets: Record<string, string> = {
    SUPABASE_URL: env.supabaseUrl(),
    SUPABASE_SERVICE_ROLE_KEY: env.supabaseServiceKey(),
    GEMINI_API_KEY: env.geminiKey(),
    GOOGLE_SERVICE_ACCOUNT_JSON: env.serviceAccountJson(),
    GEMINI_MODEL: env.geminiModel(),
    GEMINI_EMBED_MODEL: env.embedModel(),
    GEMINI_PRICE_INPUT_PER_M: String(env.priceIn()),
    GEMINI_PRICE_OUTPUT_PER_M: String(env.priceOut()),
    GEMINI_PRICE_EMBED_PER_M: String(env.priceEmbed()),
    INDEX_CONCURRENCY: process.env.INDEX_CONCURRENCY || "2",
  };

  let sandbox: Sandbox;
  const base = { resources: { vcpus: 4 }, persistent: false, env: secrets, tags: { app: "activedesign", run: runId } };
  try {
    sandbox = await Sandbox.create({ ...base, timeout: 5 * 60 * 60 * 1000 }); // Pro plan: up to 5 h
  } catch {
    sandbox = await Sandbox.create({ ...base, timeout: 45 * 60 * 1000 }); // Hobby plan: 45 min, auto-resumed after
  }
  await sandbox.writeFiles([
    { path: `${WORKDIR}/indexer.mjs`, content: script },
    { path: `${WORKDIR}/package.json`, content: pkg },
  ]);
  const install = await sandbox.runCommand({ cmd: "npm", args: ["install", "--no-audit", "--no-fund"], cwd: WORKDIR });
  if (install.exitCode !== 0) {
    const err = await install.stderr();
    await sandbox.stop().catch(() => {});
    throw new Error(`Indexer setup failed: ${err.slice(-400)}`);
  }
  await sandbox.runCommand({ cmd: "node", args: ["indexer.mjs", runId], cwd: WORKDIR, detached: true });
  await db()
    .from("index_runs")
    .update({ sandbox_name: sandbox.name, heartbeat_at: new Date().toISOString(), status: "running", message: null })
    .eq("id", runId);
  return sandbox.name;
}

export async function stopSandbox(name: string | null | undefined) {
  if (!name) return;
  try {
    const sb = await Sandbox.get({ name });
    await sb.stop();
  } catch {
    /* already gone */
  }
}
