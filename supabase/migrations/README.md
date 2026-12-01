The schema was applied to the Supabase project as migration `activedesign_init`.
Tables: clients, index_runs, clips, moments (pgvector 768), briefs, drafts, exports, ai_calls.
Functions: match_moments (semantic search), claim_clip (worker queue), bump_run (progress counters).
Storage: private bucket `media` (proxies + thumbnails, served through short-lived signed URLs).
RLS is on for every table and anon/authenticated have no access; the app talks to the database only from the server with the service role key.
