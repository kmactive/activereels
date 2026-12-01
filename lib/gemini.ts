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

/** Ask Gemini for JSON. `schema` is an OpenAPI-style response schema. */
export async function generateJSON<T>(opts: {
  system?: string;
  prompt: string;
  schema: object;
  temperature?: number;
  kind: string;
  clientId?: string;
}): Promise<T> {
  const model = env.geminiModel();
  const res = await fetch(`${BASE}/models/${model}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": env.geminiKey() },
    body: JSON.stringify({
      systemInstruction: opts.system ? { parts: [{ text: opts.system }] } : undefined,
      contents: [{ role: "user", parts: [{ text: opts.prompt }] }],
      generationConfig: {
        temperature: opts.temperature ?? 0.7,
        responseMimeType: "application/json",
        responseSchema: opts.schema,
      },
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Gemini error: ${data.error?.message || res.status}`);
  const u: Usage = data.usageMetadata || {};
  await logCall(opts.kind, model, u.promptTokenCount || 0, (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0), opts.clientId);
  const text = data.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || "").join("") || "";
  return JSON.parse(text) as T;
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
