import "server-only";
import { env } from "./env";
import { db } from "./supabase";

const BASE = "https://generativelanguage.googleapis.com/v1beta";

type Usage = { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };

async function logCall(kind: string, model: string, inTok: number, outTok: number, clientId?: string) {
  const cost =
    kind === "embed" ? (inTok / 1e6) * env.priceEmbed() : (inTok / 1e6) * env.priceIn() + (outTok / 1e6) * env.priceOut();
  await db()
    .from("ai_calls")
    .insert({ kind, model, input_tokens: inTok, output_tokens: outTok, cost_usd: cost, client_id: clientId ?? null });
}

export type Part =
  | { text: string }
  | { inlineData: { mimeType: string; data: string } }
  | { fileData: { mimeType: string; fileUri: string } };
export type Content = { role: "user" | "model"; parts: Part[] };

/** Ask Gemini for JSON. `schema` is an OpenAPI-style response schema. */
export async function generateJSON<T>(opts: {
  system?: string;
  prompt?: string;
  contents?: Content[];
  schema: object;
  temperature?: number;
  kind: string;
  clientId?: string;
}): Promise<T> {
  const contents = opts.contents ?? [{ role: "user", parts: [{ text: opts.prompt ?? "" }] }];
  const data = await call({
    systemInstruction: opts.system ? { parts: [{ text: opts.system }] } : undefined,
    contents,
    generationConfig: {
      temperature: opts.temperature ?? 0.7,
      responseMimeType: "application/json",
      responseSchema: opts.schema,
    },
  }, opts.kind, opts.clientId);
  return JSON.parse(textOf(data)) as T;
}

/** Free-form generation with optional tools (e.g. url_context). Returns text. */
export async function generateText(opts: { system?: string; contents: Content[]; tools?: object[]; kind: string; clientId?: string; temperature?: number }) {
  const data = await call({
    systemInstruction: opts.system ? { parts: [{ text: opts.system }] } : undefined,
    contents: opts.contents,
    tools: opts.tools,
    generationConfig: { temperature: opts.temperature ?? 0.4 },
  }, opts.kind, opts.clientId);
  return textOf(data);
}

/** Pull the first JSON object out of a model's text answer. */
export function looseJSON<T>(text: string): T | null {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    return JSON.parse(m[0]) as T;
  } catch {
    return null;
  }
}

async function call(body: object, kind: string, clientId?: string) {
  const model = env.geminiModel();
  let res: Response | null = null;
  let data: { error?: { message?: string }; usageMetadata?: Usage; candidates?: unknown[] } = {};
  for (let attempt = 0; attempt < 3; attempt++) {
    res = await fetch(`${BASE}/models/${model}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": env.geminiKey() },
      body: JSON.stringify(body),
    });
    data = await res.json();
    if (res.ok || ![429, 500, 503].includes(res.status)) break;
    await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
  }
  if (!res?.ok) throw new Error(`Gemini error: ${data.error?.message || res?.status}`);
  const u: Usage = data.usageMetadata || {};
  await logCall(kind, model, u.promptTokenCount || 0, (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0), clientId);
  return data;
}

function textOf(data: { candidates?: unknown[] }): string {
  const c = data.candidates?.[0] as { content?: { parts?: { text?: string; thought?: boolean }[] } } | undefined;
  return c?.content?.parts?.filter((p) => !p.thought).map((p) => p.text || "").join("") || "";
}

/** Upload bytes to the Gemini Files API (for videos and big PDFs) and wait until it's usable. */
export async function uploadFile(bytes: Uint8Array, mimeType: string, displayName: string): Promise<{ uri: string; name: string }> {
  const start = await fetch("https://generativelanguage.googleapis.com/upload/v1beta/files", {
    method: "POST",
    headers: {
      "x-goog-api-key": env.geminiKey(),
      "X-Goog-Upload-Protocol": "resumable",
      "X-Goog-Upload-Command": "start",
      "X-Goog-Upload-Header-Content-Length": String(bytes.byteLength),
      "X-Goog-Upload-Header-Content-Type": mimeType,
      "content-type": "application/json",
    },
    body: JSON.stringify({ file: { display_name: displayName.slice(0, 120) } }),
  });
  const url = start.headers.get("x-goog-upload-url");
  if (!url) throw new Error(`Couldn't send the file to the AI (${start.status})`);
  const up = await fetch(url, {
    method: "POST",
    headers: { "X-Goog-Upload-Offset": "0", "X-Goog-Upload-Command": "upload, finalize" },
    body: bytes as unknown as BodyInit,
  });
  const d = await up.json();
  if (!up.ok) throw new Error(`Couldn't send the file to the AI: ${d.error?.message || up.status}`);
  let file = d.file as { name: string; uri: string; state: string };
  for (let i = 0; i < 60 && file.state === "PROCESSING"; i++) {
    await new Promise((r) => setTimeout(r, 3000));
    file = await (await fetch(`${BASE}/${file.name}`, { headers: { "x-goog-api-key": env.geminiKey() } })).json();
  }
  if (file.state !== "ACTIVE") throw new Error("The AI couldn't open that file.");
  return { uri: file.uri, name: file.name };
}

export function deleteFile(name: string) {
  return fetch(`${BASE}/${name}`, { method: "DELETE", headers: { "x-goog-api-key": env.geminiKey() } }).catch(() => {});
}

/** Embed one or more texts at 768 dims (matches moments.embedding). */
export async function embed(texts: string[], taskType: "RETRIEVAL_QUERY" | "RETRIEVAL_DOCUMENT", clientId?: string) {
  const model = env.embedModel();
  const res = await fetch(`${BASE}/models/${model}:batchEmbedContents`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": env.geminiKey() },
    body: JSON.stringify({
      requests: texts.map((t) => ({
        model: `models/${model}`,
        content: { parts: [{ text: t }] },
        taskType,
        outputDimensionality: 768,
      })),
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Gemini embedding error: ${data.error?.message || res.status}`);
  const approxTokens = Math.ceil(texts.join(" ").length / 4);
  await logCall("embed", model, approxTokens, 0, clientId);
  return (data.embeddings as { values: number[] }[]).map((e) => normalize(e.values));
}

function normalize(v: number[]) {
  const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / n);
}

export const toPgVector = (v: number[]) => `[${v.map((x) => x.toFixed(6)).join(",")}]`;
