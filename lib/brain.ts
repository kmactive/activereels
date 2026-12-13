import "server-only";
import { db, BUCKET } from "./supabase";
import { generateJSON, generateText, looseJSON, uploadFile, deleteFile, type Content, type Part } from "./gemini";
import { brandContext, completeness, mergeProfile, missingSections, type BrandProfile } from "./brand";

// ---------- Gemini response schema for a (partial) BrandProfile ----------
const S = { type: "STRING" };
const SA = { type: "ARRAY", items: S };
export const PROFILE_SCHEMA = {
  type: "OBJECT",
  properties: {
    brand: { type: "OBJECT", properties: { name: S, person: S, one_liner: S, mission: S, offer: S } },
    goals: SA,
    audience: { type: "OBJECT", properties: { who: S, pains: SA, desires: SA, level: S } },
    pillars: {
      type: "ARRAY",
      items: { type: "OBJECT", properties: { name: S, description: S, weight: { type: "NUMBER" }, topics: SA }, required: ["name"] },
    },
    voice: { type: "OBJECT", properties: { tone: SA, do: SA, dont: SA, banned_words: SA, signature_phrases: SA } },
    hooks: { type: "OBJECT", properties: { styles: SA, formulas: SA, examples: SA, max_words: { type: "NUMBER" } } },
    cta: { type: "OBJECT", properties: { primary: S, variants: SA } },
    compliance: SA,
    text_style: {
      type: "OBJECT",
      properties: {
        font: { type: "STRING", enum: ["Inter", "Montserrat", "Poppins", "DM Sans", "Bebas Neue", "Playfair Display", "DM Serif Display", "Caveat"] },
        case: { type: "STRING", enum: ["none", "upper"] },
        color: S,
        highlight: S,
        background: { type: "STRING", enum: ["pill", "shadow", "box", "outline", "none"] },
        position: { type: "NUMBER" },
        animation: { type: "STRING", enum: ["fade-slide", "fade", "pop", "typewriter", "word", "none"] },
        notes: S,
      },
    },
    editing: {
      type: "OBJECT",
      properties: {
        pace: { type: "STRING", enum: ["calm", "medium", "fast"] },
        min_shot_s: { type: "NUMBER" },
        max_shot_s: { type: "NUMBER" },
        first_shot: S,
        prefer_framing: SA,
        avoid: SA,
        transitions: S,
        color_look: S,
        music_vibe: S,
        default_length_s: { type: "NUMBER" },
        notes: SA,
      },
    },
    cadence: { type: "OBJECT", properties: { reels_per_week: { type: "NUMBER" }, best_lengths: { type: "ARRAY", items: { type: "NUMBER" } } } },
  },
};

export async function loadProfile(clientId: string): Promise<BrandProfile> {
  const { data } = await db().from("brand_profiles").select("profile").eq("client_id", clientId).maybeSingle();
  return (data?.profile as BrandProfile) ?? {};
}

export async function saveProfile(clientId: string, profile: BrandProfile) {
  const score = completeness(profile);
  await db().from("brand_profiles").upsert({ client_id: clientId, profile, completeness: score, updated_at: new Date().toISOString() });
  // Keep the client's short context (used by the footage indexer) in step with the strategy.
  const ctx = brandContext(profile).slice(0, 1800);
  const patch: Record<string, unknown> = {};
  if (ctx) patch.context = ctx;
  if (profile.brand?.person) patch.person_name = profile.brand.person;
  if (Object.keys(patch).length) await db().from("clients").update(patch).eq("id", clientId);
  return score;
}

// ---------- the interview ----------
const TOPICS = `1. The brand and the person on camera; what they offer
2. Goals for Reels (followers, leads, bookings, authority…)
3. Ideal viewer: who they are, what they struggle with, what they want
4. Content pillars and roughly what share of posts each should get
5. Voice: tone, words they love, words/claims to never use
6. Hooks that work for them (styles, formulas, past winners) and reference accounts
7. Call to action
8. Rules: legal/medical/compliance limits
9. Text on screen: font feel, colours, placement, caps, animation
10. Editing: pace (calm/medium/fast), first shot, favourite shot types, things to avoid, transitions, colour look, music vibe, usual length
11. Posting cadence`;

type Turn = { reply: string; quick_replies?: string[]; profile_update?: BrandProfile; topic?: string; done?: boolean };

export async function interviewTurn(clientId: string, userText: string, sourceIds: string[] = []) {
  const [{ data: client }, profile, { data: history }, { data: sources }] = await Promise.all([
    db().from("clients").select("name,person_name,context").eq("id", clientId).single(),
    loadProfile(clientId),
    db().from("brain_messages").select("role,content").eq("client_id", clientId).order("id", { ascending: false }).limit(30),
    db().from("brand_sources").select("id,kind,title,summary,status").eq("client_id", clientId).order("created_at", { ascending: false }).limit(25),
  ]);

  if (userText.trim() || sourceIds.length) {
    await db().from("brain_messages").insert({ client_id: clientId, role: "user", content: userText.trim() || "(shared files)", source_ids: sourceIds });
  }

  const attached = (sources ?? []).filter((s) => sourceIds.includes(s.id));
  const contents: Content[] = [...(history ?? [])].reverse().map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] }));
  const now = [
    userText.trim() || (history?.length ? "(no text)" : "Start the onboarding."),
    attached.length ? `\n[They just shared: ${attached.map((s) => `${s.kind} "${s.title}" → ${s.summary ?? "still being read"}`).join(" | ")}]` : "",
  ].join("");
  contents.push({ role: "user", parts: [{ text: now }] });

  const system = `You are "the Activator", the onboarding strategist inside ActiveDesign, an AI tool that automatically edits B-roll Instagram Reels (9:16, text on screen) from a client's raw footage.
You are interviewing the social media manager about the client "${client?.name}" so the app can create Reels on autopilot, with the strategy already built in.

How to interview:
- Warm, sharp, concise. One focused question per turn (two short related ones at most). Never a wall of questions.
- Acknowledge what they said in one short line, then ask the next most valuable thing you don't know yet.
- Offer 2–5 tappable quick_replies when the question has typical answers (e.g. "Calm & cinematic", "Medium", "Fast & punchy").
- Invite them to drop screenshots of Reels they love, links, example videos, or strategy PDFs whenever it would save them typing (especially for hooks, text style and editing style).
- If they share files, say what you took from them.
- Extract everything useful into profile_update, using ONLY what they told you or what their files show (never invent facts). For lists you change, return the complete updated list. Weights for pillars are percentages that add up to ~100.
- When the core is known (brand, audience, pillars, voice, hooks, editing, text style), set done=true and tell them they can hit "Make my Reels". They can keep refining anytime.

Topics to cover (skip what's known):
${TOPICS}

What we already know:
${brandContext(profile, client?.context) || "(nothing yet)"}
Still missing: ${missingSections(profile).join(", ") || "nothing major"}
Files they've shared: ${(sources ?? []).map((s) => `${s.kind} "${s.title}"${s.summary ? `: ${s.summary}` : ` (${s.status})`}`).join(" | ") || "none"}`;

  const out = await generateJSON<Turn>({
    kind: "brain_interview",
    clientId,
    system,
    contents,
    temperature: 0.6,
    schema: {
      type: "OBJECT",
      properties: {
        reply: S,
        quick_replies: SA,
        profile_update: PROFILE_SCHEMA,
        topic: S,
        done: { type: "BOOLEAN" },
      },
      required: ["reply"],
    },
  });

  const next = mergeProfile(profile, out.profile_update ?? {});
  const score = await saveProfile(clientId, next);
  await db().from("brain_messages").insert({ client_id: clientId, role: "assistant", content: out.reply });
  return { reply: out.reply, quick_replies: (out.quick_replies ?? []).slice(0, 5), done: !!out.done, profile: next, completeness: score };
}

// ---------- reading uploads ----------
type Analysis = { title?: string; summary: string; takeaways?: string[]; profile_update?: BrandProfile };

const ANALYSIS_SCHEMA = {
  type: "OBJECT",
  properties: { title: S, summary: S, takeaways: SA, profile_update: PROFILE_SCHEMA },
  required: ["summary"],
};

const ASK: Record<string, string> = {
  pdf: "This is a strategy / brand document. Extract everything that helps make Instagram Reels for this client: brand, goals, audience, content pillars (with weights if stated), voice, hooks, CTA, compliance rules, visual and editing preferences, posting cadence.",
  image:
    "This is a screenshot of a Reel or post they like (or their own). Describe what makes it work and extract reusable style: the hook wording pattern, on-screen text style (font feel, weight, colours as hex, case, background pill/box/shadow/outline, vertical position as % from top), layout and visual look. Put hook patterns into hooks.formulas/examples and the text look into text_style.",
  video:
    "This is an example Reel they like (or one of theirs). Analyse the edit precisely: the hook and how fast it lands, average shot length in seconds and pace, shot types, transitions, on-screen text style (font feel, colours as hex, case, background, position, animation), colour look, music vibe, length, CTA. Put measurable editing choices in editing (min_shot_s, max_shot_s, pace, transitions, color_look, music_vibe) and text_style.",
  link: "This is a web page they shared (their site, a reference account, an article or a post). Extract what's useful for their Reels strategy.",
  note: "These are notes they pasted. Extract what's useful for their Reels strategy.",
};

export async function analyzeSource(sourceId: string) {
  const { data: src, error } = await db().from("brand_sources").select("*").eq("id", sourceId).single();
  if (error) throw error;
  const clientId = src.client_id as string;
  let geminiFile: string | null = null;
  try {
    const parts: Part[] = [];
    if (src.kind === "link") {
      const page = await readPage(src.url);
      if (page.text.length > 400) parts.push({ text: `URL: ${src.url}\nTitle: ${page.title}\n\n${page.text}` });
      else {
        // Social sites block plain fetches: let the model read the URL itself.
        const raw = await generateText({
          kind: "brain_link",
          clientId,
          tools: [{ url_context: {} }],
          contents: [{ role: "user", parts: [{ text: `${ASK.link}\nURL: ${src.url}\n${page.title ? `Page title: ${page.title}\n` : ""}Reply with JSON only: {"title": string, "summary": string, "takeaways": string[], "profile_update": object (same fields as a brand profile: hooks, voice, text_style, editing, pillars...)}` }] }],
        });
        const parsed = looseJSON<Analysis>(raw);
        if (!parsed?.summary) throw new Error("Couldn't read that link. For Instagram or TikTok, upload a screenshot or a screen recording instead.");
        return finish(src, parsed);
      }
    } else if (src.kind === "note") {
      parts.push({ text: src.summary || "" });
    } else {
      const { data: blob, error: dErr } = await db().storage.from(BUCKET).download(src.storage_path);
      if (dErr || !blob) throw new Error("The upload didn't finish. Try again.");
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const mime = src.mime_type || blob.type || "application/octet-stream";
      if (src.kind === "video" || bytes.byteLength > 15 * 1024 * 1024) {
        const f = await uploadFile(bytes, mime, src.title || "upload");
        geminiFile = f.name;
        parts.push({ fileData: { mimeType: mime, fileUri: f.uri } });
      } else {
        parts.push({ inlineData: { mimeType: mime, data: Buffer.from(bytes).toString("base64") } });
      }
    }
    parts.push({ text: `${ASK[src.kind] ?? ASK.note}\nFile name: ${src.title ?? ""}\nGive a one-sentence summary, 2–6 concrete takeaways, and a profile_update with only what this source clearly shows.` });
    const out = await generateJSON<Analysis>({ kind: `brain_${src.kind}`, clientId, contents: [{ role: "user", parts }], schema: ANALYSIS_SCHEMA, temperature: 0.2 });
    return finish(src, out);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await db().from("brand_sources").update({ status: "failed", error: msg.slice(0, 400) }).eq("id", sourceId);
    throw e;
  } finally {
    if (geminiFile) deleteFile(geminiFile);
  }
}

async function finish(src: { id: string; client_id: string; title: string | null; kind: string }, a: Analysis) {
  const profile = await loadProfile(src.client_id);
  const refs = (a.takeaways ?? []).slice(0, 6).map((t) => ({ source_id: src.id, title: src.title ?? a.title ?? src.kind, takeaway: t }));
  const next = mergeProfile(profile, { ...(a.profile_update ?? {}), references: refs }, { append: true });
  await saveProfile(src.client_id, next);
  await db()
    .from("brand_sources")
    .update({ status: "ready", summary: a.summary.slice(0, 600), analysis: a, title: src.title || a.title || null, error: null })
    .eq("id", src.id);
  return { summary: a.summary, takeaways: a.takeaways ?? [], profile: next };
}

async function readPage(url: string): Promise<{ title: string; text: string }> {
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) throw new Error("bad url");
    if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(u.hostname) || u.hostname.endsWith(".internal")) throw new Error("bad url");
    const res = await fetch(u, { headers: { "user-agent": "Mozilla/5.0 (compatible; ActiveDesignBot/1.0)" }, redirect: "follow", signal: AbortSignal.timeout(12000) });
    const html = (await res.text()).slice(0, 2_000_000);
    const title = (html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] ?? "").trim();
    const metas = [...html.matchAll(/<meta[^>]+(?:name|property)=["'](?:description|og:description|og:title)["'][^>]+content=["']([^"']+)["']/gi)].map((m) => m[1]);
    const body = html
      .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;|&#160;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/\s+/g, " ")
      .trim();
    return { title, text: [...metas, body].join("\n").slice(0, 30000) };
  } catch {
    return { title: "", text: "" };
  }
}
