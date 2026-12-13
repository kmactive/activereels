-- Brand Brain: the client's strategy, learned through the onboarding interview + uploads.
create table public.brand_profiles (
  client_id uuid primary key references public.clients(id) on delete cascade,
  profile jsonb not null default '{}',
  completeness int not null default 0,
  updated_at timestamptz not null default now()
);

create table public.brand_sources (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  kind text not null check (kind in ('pdf','image','video','link','note','audio')),
  title text,
  storage_path text,
  url text,
  mime_type text,
  status text not null default 'pending' check (status in ('pending','ready','failed')),
  summary text,
  analysis jsonb,
  error text,
  created_at timestamptz not null default now()
);
create index on public.brand_sources (client_id, created_at desc);

create table public.brain_messages (
  id bigint generated always as identity primary key,
  client_id uuid not null references public.clients(id) on delete cascade,
  role text not null check (role in ('user','assistant')),
  content text not null,
  source_ids uuid[] not null default '{}',
  created_at timestamptz not null default now()
);
create index on public.brain_messages (client_id, id);

-- Music / audio library per client (uploaded tracks).
create table public.client_audio (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  name text not null,
  storage_path text not null,
  duration_s numeric(10,3),
  vibe text,
  created_at timestamptz not null default now()
);
create index on public.client_audio (client_id);

-- Autopilot batches: the app plans + builds reels from the strategy.
create table public.autopilot_runs (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  status text not null default 'running' check (status in ('running','done','failed')),
  requested int not null,
  made int not null default 0,
  message text,
  plan jsonb,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index on public.autopilot_runs (client_id, created_at desc);

alter table public.briefs add column if not exists source text not null default 'manual';   -- manual | autopilot
alter table public.briefs add column if not exists angle text;                              -- why the AI chose this idea
alter table public.briefs add column if not exists autopilot_run_id uuid references public.autopilot_runs(id) on delete set null;
alter table public.drafts add column if not exists review_status text not null default 'new'
  check (review_status in ('new','approved','needs_changes'));

-- Edit history signals the Brand Brain learns from.
create table public.brand_learnings (
  id bigint generated always as identity primary key,
  client_id uuid not null references public.clients(id) on delete cascade,
  kind text not null,
  detail jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index on public.brand_learnings (client_id, created_at desc);

alter table public.brand_profiles enable row level security;
alter table public.brand_sources enable row level security;
alter table public.brain_messages enable row level security;
alter table public.client_audio enable row level security;
alter table public.autopilot_runs enable row level security;
alter table public.brand_learnings enable row level security;
revoke all on public.brand_profiles, public.brand_sources, public.brain_messages, public.client_audio, public.autopilot_runs, public.brand_learnings from anon, authenticated;
grant all on public.brand_profiles, public.brand_sources, public.brain_messages, public.client_audio, public.autopilot_runs, public.brand_learnings to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Uploads (PDFs, screenshots, example reels, music) can be bigger than thumbnails.
update storage.buckets set file_size_limit = 52428800 where id = 'media';
