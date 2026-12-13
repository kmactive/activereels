// ActiveDesign indexer. Runs inside a Vercel Sandbox (it has ffmpeg and no time limit worth worrying about).
// For each pending clip: stream the original from Drive → 480p proxy + thumbnail → Supabase Storage,
// let Gemini watch the proxy and log timestamped moments → embed → save. Progress lives in Postgres,
// so a closed browser or a crashed sandbox just means the next worker picks up where this one stopped.
import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import ffmpegPath from "ffmpeg-static";
import ffprobe from "ffprobe-static";

const RUN_ID = process.argv[2];
const E = process.env;
const sb = createClient(E.SUPABASE_URL, E.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const MODEL = E.GEMINI_MODEL || "gemini-3.8-flash";
const EMBED_MODEL = E.GEMINI_EMBED_MODEL || "gemini-embedding-001";
const PRICE_IN = Number(E.GEMINI_PRICE_INPUT_PER_M || 0.5);
const PRICE_OUT = Number(E.GEMINI_PRICE_OUTPUT_PER_M || 3);
const PRICE_EMBED = Number(E.GEMINI_PRICE_EMBED_PER_M || 0.15);
const CONCURRENCY = Number(E.INDEX_CONCURRENCY || 2);
const MONTHLY_LIMIT = Number(E.INDEX_MONTHLY_CLIP_LIMIT || 0); // 0 = no cap
const MONTH_START = E.INDEX_MONTH_START || new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).toISOString();
const GEM = "https://generativelanguage.googleapis.com";
const BUCKET = "media";
const MAX_PROXY_BYTES = 45 * 1024 * 1024; // stays under Supabase's 50 MB per-file limit

const log = (...a) => console.log(new Date().toISOString(), ...a);

// ---------- Google Drive access (connected account, or the shared service account) ----------
let tok = null;
async function driveToken() {
  if (tok && tok.exp > Date.now() + 120_000) return tok.token;
  if (E.GOOGLE_REFRESH_TOKEN) {
    const r = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: E.GOOGLE_REFRESH_TOKEN, client_id: E.GOOGLE_CLIENT_ID, client_secret: E.GOOGLE_CLIENT_SECRET }),
    });
    const j = await r.json();
    if (!r.ok) throw new Error(`Google auth: ${j.error_description || j.error}`);
    tok = { token: j.access_token, exp: Date.now() + j.expires_in * 1000 };
    return tok.token;
  }
  const raw = E.GOOGLE_SERVICE_ACCOUNT_JSON.trim();
  const sa = JSON.parse(raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8"));
  const key = String(sa.private_key).replace(/\\n/g, "\n");
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const unsigned = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({
    iss: sa.client_email,
    scope: "https://www.googleapis.com/auth/drive.readonly",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  })}`;
  const sig = crypto.createSign("RSA-SHA256").update(unsigned).sign(key).toString("base64url");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${sig}` }),
  });
  const d = await res.json();
  if (!res.ok) throw new Error(`Google auth: ${d.error_description || d.error}`);
  tok = { token: d.access_token, exp: Date.now() + d.expires_in * 1000 };
  return tok.token;
}

// ---------- processes ----------
function run(bin, args, { timeoutMs = 60 * 60 * 1000 } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => {
      err += d;
      if (err.length > 20000) err = err.slice(-10000);
    });
    const t = setTimeout(() => p.kill("SIGKILL"), timeoutMs);
    p.on("close", (code) => {
      clearTimeout(t);
      if (code === 0) resolve(out);
      else reject(new Error(`${path.basename(bin)} exited ${code}: ${err.slice(-800)}`));
    });
  });
}

const driveUrl = (id) => E.DRIVE_URL_OVERRIDE ? E.DRIVE_URL_OVERRIDE.replace("{id}", id) : `https://www.googleapis.com/drive/v3/files/${id}?alt=media&supportsAllDrives=true`;

// Download the original with Node (reliable DNS/TLS), then run ffmpeg/ffprobe on the local file.
// The bundled static ffprobe crashed when reading Drive URLs directly.
async function download(fileId, outPath) {
  for (let attempt = 1; ; attempt++) {
    try {
      const token = await driveToken();
      const res = await fetch(driveUrl(fileId), { headers: { authorization: `Bearer ${token}` } });
      if (!res.ok || !res.body) throw new Error(`Drive download ${res.status}: ${(await res.text().catch(() => "")).slice(0, 200)}`);
      await pipeline(Readable.fromWeb(res.body), createWriteStream(outPath));
      return;
    } catch (e) {
      if (attempt >= 3) throw e;
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
}

async function probe(src) {
  const out = await run(ffprobe.path, [
    "-v", "error",
    "-show_entries", "format=duration:stream=codec_type,width,height,r_frame_rate:stream_tags=rotate:stream_side_data_list",
    "-of", "json", src,
  ], { timeoutMs: 5 * 60 * 1000 });
  const j = JSON.parse(out);
  const v = (j.streams || []).find((s) => s.codec_type === "video") || {};
  const [n, d] = String(v.r_frame_rate || "0/1").split("/").map(Number);
  let w = v.width, h = v.height;
  const rot = Math.abs(Number(v.side_data_list?.find((x) => x.rotation != null)?.rotation ?? v.tags?.rotate ?? 0)) % 360;
  if (rot === 90 || rot === 270) [w, h] = [h, w];
  return { duration: Number(j.format?.duration || 0), width: w, height: h, fps: d ? n / d : null };
}

async function makeProxy(src, duration, outPath) {
  // Bitrate sized so even long takes stay under the storage per-file limit.
  const audioK = 32;
  const budgetK = Math.floor((MAX_PROXY_BYTES * 8) / Math.max(duration, 1) / 1000) - audioK - 20;
  const videoK = Math.max(120, Math.min(900, budgetK));
  await run(ffmpegPath, [
    "-hide_banner", "-loglevel", "error", "-y",
    "-i", src,
    "-map", "0:v:0", "-map", "0:a:0?",
    "-vf", "scale='if(gt(iw,ih),-2,480)':'if(gt(iw,ih),480,-2)',fps=24,format=yuv420p",
    "-c:v", "libx264", "-preset", "veryfast", "-b:v", `${videoK}k`, "-maxrate", `${videoK * 1.5}k`, "-bufsize", `${videoK * 2}k`,
    "-c:a", "aac", "-ac", "1", "-b:a", `${audioK}k`,
    "-movflags", "+faststart",
    outPath,
  ]);
}

async function frame(src, atS, outPath, width = 360) {
  await run(ffmpegPath, [
    "-hide_banner", "-loglevel", "error", "-y", "-ss", String(Math.max(0, atS)), "-i", src,
    "-frames:v", "1", "-vf", `scale=${width}:-2`, "-q:v", "5", outPath,
  ], { timeoutMs: 60_000 });
}

async function upload(storagePath, filePath, contentType) {
  const body = await fs.readFile(filePath);
  const { error } = await sb.storage.from(BUCKET).upload(storagePath, body, { contentType, upsert: true });
  if (error) throw new Error(`Storage upload ${storagePath}: ${error.message}`);
}

// ---------- Gemini ----------
async function geminiUpload(filePath, displayName) {
  const size = (await fs.stat(filePath)).size;
  const start = await fetch(`${GEM}/upload/v1beta/files`, {
    method: "POST",
    headers: {
      "x-goog-api-key": E.GEMINI_API_KEY,
      "X-Goog-Upload-Protocol": "resumable",
      "X-Goog-Upload-Command": "start",
      "X-Goog-Upload-Header-Content-Length": String(size),
      "X-Goog-Upload-Header-Content-Type": "video/mp4",
      "content-type": "application/json",
    },
    body: JSON.stringify({ file: { display_name: displayName } }),
  });
  const url = start.headers.get("x-goog-upload-url");
  if (!url) throw new Error(`Gemini upload start failed: ${start.status} ${await start.text()}`);
  const up = await fetch(url, {
    method: "POST",
    headers: { "X-Goog-Upload-Offset": "0", "X-Goog-Upload-Command": "upload, finalize", "content-length": String(size) },
    body: await fs.readFile(filePath),
  });
  const d = await up.json();
  if (!up.ok) throw new Error(`Gemini upload failed: ${JSON.stringify(d).slice(0, 300)}`);
  let file = d.file;
  for (let i = 0; i < 120 && file.state === "PROCESSING"; i++) {
    await new Promise((r) => setTimeout(r, 5000));
    file = await (await fetch(`${GEM}/v1beta/${file.name}`, { headers: { "x-goog-api-key": E.GEMINI_API_KEY } })).json();
  }
  if (file.state !== "ACTIVE") throw new Error(`Gemini could not process the video (state ${file.state})`);
  return file;
}

const MOMENT_SCHEMA = {
  type: "OBJECT",
  properties: {
    clip_summary: { type: "STRING" },
    moments: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          start_s: { type: "NUMBER" },
          end_s: { type: "NUMBER" },
          description: { type: "STRING" },
          subject: { type: "STRING" },
          action: { type: "STRING" },
          framing: { type: "STRING", enum: ["face", "close-up", "medium", "wide"] },
          setting: { type: "STRING" },
          mood: { type: "STRING" },
          energy: { type: "STRING", enum: ["low", "medium", "high"] },
          tags: { type: "ARRAY", items: { type: "STRING" } },
          shows_person: { type: "BOOLEAN" },
          quality_ok: { type: "BOOLEAN" },
          quality_notes: { type: "STRING" },
          score: { type: "NUMBER" },
        },
        required: ["start_s", "end_s", "description", "framing", "shows_person", "quality_ok", "score", "tags"],
      },
    },
  },
  required: ["moments"],
};

function momentPrompt(client, clip, duration) {
  const who = client.person_name || "the main on-camera person";
  return `You are logging raw camera footage for a social video editor. The footage belongs to ${client.name}.
${client.context ? `About the client: ${client.context}\n` : ""}The main person to recognise is ${who}.
Clip: "${clip.folder_path ? clip.folder_path + "/" : ""}${clip.name}", ${duration.toFixed(1)} seconds long.

Watch the whole clip and split it into usable B-roll moments (usually 2–12 seconds each, never overlapping).
Every distinct shot, angle change, or action change is a new moment. Cover the whole clip, including weak parts
(mark those quality_ok=false so editors can skip them).

For each moment give:
- start_s / end_s in seconds from the start of THIS clip (decimals ok, end_s <= ${duration.toFixed(1)})
- description: one vivid, searchable sentence an editor would type, e.g. "${who} smiling warmly at a patient in the dental chair, soft window light"
- subject, action, setting, mood: a few words each
- framing: face (a person's face is the focus), close-up (hands/objects/detail), medium, or wide
- energy: low / medium / high
- tags: 4–10 lowercase keywords (objects, actions, places, props like "tongue scraper", "toothbrush", "x-ray")
- shows_person: true only if ${who} is clearly visible
- quality_ok: false if shaky, out of focus, badly exposed, the camera is being set up, or people are mid-blink/awkward
- quality_notes: short reason when quality_ok is false or anything an editor should know
- score: 1–10, how strong this is as Instagram B-roll (trustworthy, beautiful, on-brand)`;
}

async function describeClip(client, clip, proxyPath, duration) {
  const file = await geminiUpload(proxyPath, `${clip.name}`);
  try {
    const res = await fetch(`${GEM}/v1beta/models/${MODEL}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": E.GEMINI_API_KEY },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ fileData: { mimeType: "video/mp4", fileUri: file.uri } }, { text: momentPrompt(client, clip, duration) }] }],
        generationConfig: {
          temperature: 0.2,
          responseMimeType: "application/json",
          responseSchema: MOMENT_SCHEMA,
          mediaResolution: "MEDIA_RESOLUTION_LOW",
        },
      }),
    });
    const d = await res.json();
    if (!res.ok) throw new Error(`Gemini: ${d.error?.message || res.status}`);
    const u = d.usageMetadata || {};
    const inTok = u.promptTokenCount || 0;
    const outTok = (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0);
    await recordCall("describe_clip", MODEL, inTok, outTok, (inTok / 1e6) * PRICE_IN + (outTok / 1e6) * PRICE_OUT);
    const text = d.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "{}";
    return JSON.parse(text);
  } finally {
    fetch(`${GEM}/v1beta/${file.name}`, { method: "DELETE", headers: { "x-goog-api-key": E.GEMINI_API_KEY } }).catch(() => {});
  }
}

async function embedTexts(texts) {
  const out = [];
  for (let i = 0; i < texts.length; i += 100) {
    const chunk = texts.slice(i, i + 100);
    const res = await fetch(`${GEM}/v1beta/models/${EMBED_MODEL}:batchEmbedContents`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": E.GEMINI_API_KEY },
      body: JSON.stringify({
        requests: chunk.map((t) => ({
          model: `models/${EMBED_MODEL}`,
          content: { parts: [{ text: t }] },
          taskType: "RETRIEVAL_DOCUMENT",
          outputDimensionality: 768,
        })),
      }),
    });
    const d = await res.json();
    if (!res.ok) throw new Error(`Embedding: ${d.error?.message || res.status}`);
    const tokens = Math.ceil(chunk.join(" ").length / 4);
    await recordCall("embed", EMBED_MODEL, tokens, 0, (tokens / 1e6) * PRICE_EMBED);
    for (const e of d.embeddings) {
      const n = Math.sqrt(e.values.reduce((s, x) => s + x * x, 0)) || 1;
      out.push(`[${e.values.map((x) => (x / n).toFixed(6)).join(",")}]`);
    }
  }
  return out;
}

let clientRow;
async function recordCall(kind, model, inTok, outTok, cost) {
  await sb.from("ai_calls").insert({ kind, model, input_tokens: inTok, output_tokens: outTok, cost_usd: cost, run_id: RUN_ID, client_id: clientRow.id });
  await sb.rpc("bump_run", { p_run_id: RUN_ID, p_calls: 1, p_in: inTok, p_out: outTok, p_cost: cost });
}

// ---------- one clip ----------
async function processClip(clip) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "clip-"));
  const t0 = Date.now();
  try {
    log(`▶ ${clip.folder_path}/${clip.name}`);
    const src = path.join(dir, "original" + (path.extname(clip.name) || ".mp4"));
    await download(clip.drive_file_id, src);
    const meta = await probe(src);
    if (!meta.duration) throw new Error("Could not read the video's length");
    const proxy = path.join(dir, "proxy.mp4");
    await makeProxy(src, meta.duration, proxy);
    await fs.rm(src, { force: true }); // free disk space as soon as the proxy exists
    const base = `${clip.client_id}/${clip.id}`;
    const thumb = path.join(dir, "thumb.jpg");
    await frame(proxy, Math.min(meta.duration * 0.3, meta.duration - 0.5), thumb, 480);
    await upload(`${base}/proxy.mp4`, proxy, "video/mp4");
    await upload(`${base}/thumb.jpg`, thumb, "image/jpeg");
    await sb.from("clips").update({
      duration_s: meta.duration, width: meta.width, height: meta.height, fps: meta.fps,
      proxy_path: `${base}/proxy.mp4`, thumb_path: `${base}/thumb.jpg`,
    }).eq("id", clip.id);

    const result = await describeClip(clientRow, clip, proxy, meta.duration);
    const moments = (result.moments || [])
      .map((m) => ({ ...m, start_s: Math.max(0, Number(m.start_s) || 0), end_s: Math.min(meta.duration, Number(m.end_s) || 0) }))
      .filter((m) => m.end_s - m.start_s >= 1)
      .sort((a, b) => a.start_s - b.start_s);

    const rows = [];
    for (let i = 0; i < moments.length; i++) {
      const m = moments[i];
      const tp = path.join(dir, `m${i}.jpg`);
      await frame(proxy, (m.start_s + m.end_s) / 2, tp, 360);
      const sp = `${base}/m${i}.jpg`;
      await upload(sp, tp, "image/jpeg");
      rows.push({ m, sp });
    }
    const embeddings = rows.length
      ? await embedTexts(rows.map(({ m }) =>
          [m.description, m.subject, m.action, m.setting, m.mood, `framing: ${m.framing}`, (m.tags || []).join(", "),
           m.shows_person ? `${clientRow.person_name || "main person"} on screen` : ""].filter(Boolean).join(". ")))
      : [];

    await sb.from("moments").delete().eq("clip_id", clip.id); // clean slate on retries
    if (rows.length) {
      const { error } = await sb.from("moments").insert(rows.map(({ m, sp }, i) => ({
        clip_id: clip.id, client_id: clip.client_id, start_s: m.start_s, end_s: m.end_s,
        description: m.description, subject: m.subject, action: m.action, framing: m.framing, setting: m.setting,
        mood: m.mood, energy: m.energy, tags: (m.tags || []).map((t) => String(t).toLowerCase()),
        shows_person: !!m.shows_person, quality_ok: m.quality_ok !== false, quality_notes: m.quality_notes || null,
        score: Math.max(0, Math.min(10, Number(m.score) || 5)), thumb_path: sp, embedding: embeddings[i],
      })));
      if (error) throw new Error(`Saving moments: ${error.message}`);
    }
    await sb.from("clips").update({ status: "indexed", indexed_at: new Date().toISOString(), error: null }).eq("id", clip.id);
    await sb.rpc("bump_run", { p_run_id: RUN_ID, p_done: 1 });
    log(`✓ ${clip.name}: ${rows.length} moments in ${Math.round((Date.now() - t0) / 1000)}s`);
  } catch (e) {
    const final = clip.attempts >= 3;
    log(`✗ ${clip.name}: ${e.message}`);
    await sb.from("clips").update({ status: final ? "failed" : "pending", error: String(e.message).slice(0, 1000) }).eq("id", clip.id);
    if (final) await sb.rpc("bump_run", { p_run_id: RUN_ID, p_failed: 1 });
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

async function loop(n) {
  for (;;) {
    const { data: run } = await sb.from("index_runs").select("status").eq("id", RUN_ID).single();
    if (run?.status === "stopped") return log(`worker ${n}: run stopped`);
    if (MONTHLY_LIMIT > 0) {
      // One "describe_clip" call per clip watched, across all clients, this calendar month.
      const { count } = await sb.from("ai_calls").select("id", { count: "exact", head: true })
        .eq("kind", "describe_clip").gte("created_at", MONTH_START);
      if ((count ?? 0) >= MONTHLY_LIMIT) {
        await sb.from("index_runs").update({ status: "stopped", message: E.INDEX_LIMIT_MESSAGE || "Monthly clip limit reached.", finished_at: new Date().toISOString() }).eq("id", RUN_ID);
        return log(`worker ${n}: monthly limit of ${MONTHLY_LIMIT} clips reached`);
      }
    }
    const { data, error } = await sb.rpc("claim_clip", { p_client_id: clientRow.id });
    if (error) throw error;
    const clip = data?.[0];
    if (!clip) return log(`worker ${n}: nothing left`);
    await processClip(clip);
  }
}

async function main() {
  const { data: runRow, error } = await sb.from("index_runs").select("*, clients(*)").eq("id", RUN_ID).single();
  if (error) throw error;
  clientRow = runRow.clients;
  await sb.from("index_runs").update({ status: "running", heartbeat_at: new Date().toISOString(), message: null }).eq("id", RUN_ID);
  const hb = setInterval(() => {
    sb.from("index_runs").update({ heartbeat_at: new Date().toISOString() }).eq("id", RUN_ID).then(() => {});
  }, 30_000);
  await Promise.all(Array.from({ length: CONCURRENCY }, (_, i) => loop(i + 1)));
  clearInterval(hb);
  const { count } = await sb.from("clips").select("id", { count: "exact", head: true })
    .eq("client_id", clientRow.id).in("status", ["pending", "processing"]);
  const { data: cur } = await sb.from("index_runs").select("status").eq("id", RUN_ID).single();
  if (cur?.status !== "stopped") {
    await sb.from("index_runs").update({
      status: count ? "running" : "done",
      finished_at: count ? null : new Date().toISOString(),
      heartbeat_at: new Date().toISOString(),
    }).eq("id", RUN_ID);
  }
  log("indexer finished");
}

main().catch(async (e) => {
  console.error(e);
  await sb.from("index_runs").update({ message: String(e.message || e).slice(0, 500) }).eq("id", RUN_ID);
  process.exit(1);
});
