-- HabiForge Supabase / PostgreSQL Schema (JSONB)
-- Tables: missions, layouts, layout_versions, analysis_results

create table if not exists public.missions (
  id text primary key,
  name text not null,
  crew_size integer not null check (crew_size >= 1 and crew_size <= 16),
  mission_days integer not null check (mission_days >= 1),
  habitat_shape text not null,
  config_json jsonb not null,
  created_at timestamptz not null default now()
);

create table if not exists public.layouts (
  id text primary key,
  mission_id text references public.missions(id) on delete set null,
  name text not null,
  strategy text,
  layout_json jsonb not null,
  validation_json jsonb not null,
  saved_at timestamptz not null default now()
);

create table if not exists public.layout_versions (
  id text primary key,
  layout_id text not null references public.layouts(id) on delete cascade,
  version_number integer not null,
  snapshot_json jsonb not null,
  created_at timestamptz not null default now()
);

create table if not exists public.analysis_results (
  id text primary key,
  layout_id text not null references public.layouts(id) on delete cascade,
  total_score integer not null,
  category_scores_json jsonb not null,
  issues_json jsonb not null,
  volume_stats_json jsonb not null,
  analyzed_at timestamptz not null default now()
);
