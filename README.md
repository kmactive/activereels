# ActiveDesign

AI B-roll editor for KM Active Design. It turns a client's raw Google Drive footage into 9:16 Reels with text on screen.

**Slice 1: Library + indexer.** Add a client and their Drive folder. A background worker (Vercel Sandbox + ffmpeg) streams each clip from Drive, makes a 480p proxy and thumbnails, has Gemini log timestamped moments, and embeds them for search.
**Slice 2: Brief → drafts.** Write a hook and 2–4 lines, or ask for ideas. The app builds three alternative drafts (Best match / Face-forward / Details & close-ups) and plays them in a phone preview.

Coming next: Slice 3 (editor) and Slice 4 (export to Drive).

## How it works

| Piece | Where |
| --- | --- |
| Password gate | `proxy.ts`, `app/api/login` |
| Drive (service account, read-only) | `lib/google.ts` |
| Indexer worker (runs in Vercel Sandbox) | `worker/indexer.mjs`, launched by `lib/sandbox.ts` |
| Resume if the worker stops | `lib/runs.ts` (on every status check) + daily cron `app/api/cron/resume` |
| Semantic search | `match_moments` in Postgres (pgvector), `app/api/clients/[id]/search` |
| Auto-assembly rules | `lib/assemble.ts`, timing in `lib/timing.ts` |
| Cost log | `ai_calls` table; shown on the indexing card |
| Monthly clip cap (default 40, `INDEX_MONTHLY_CLIP_LIMIT`, 0 = off) | `lib/quota.ts`, checked before a sandbox starts and before each clip |

Rules built into the assembler:
- The person's face goes first when possible.
- Moments used in the client's last 5 exports are skipped.
- Shots flagged as low quality are skipped.
- Shots run 2.5–5 s each and are timed to the text lines.
- Back-to-back shots from the same take are avoided.
- The three drafts are pushed apart from each other.

## Environment variables

See `.env.example`. Set them in Vercel → Project → Settings → Environment Variables.

## Local dev

```bash
npm install
cp .env.example .env.local   # fill in values
npm run dev
```

Indexing needs a Vercel OIDC token locally (`vercel env pull`); in the deployed app it works automatically.
