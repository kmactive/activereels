-- Per-user Google Drive connections (OAuth) instead of one shared service account.
create table if not exists public.google_connections (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  refresh_token_enc text not null,
  scope text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.google_connections enable row level security;
-- No policies: only the server (service role) can read or write tokens.

alter table public.clients
  add column if not exists google_connection_id uuid references public.google_connections(id) on delete set null;
