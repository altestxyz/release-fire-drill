-- Release Fire Drill: server-owned tables.
-- Browsers never touch these directly: every read and write goes through the
-- app's /api routes, which connect as service_role. So anon and authenticated
-- get no grants and no policies, and RLS stays on.

create table public.signal_snapshots (
  room_id    text primary key,
  signals    jsonb not null,
  fetched_at timestamptz not null default now()
);

create table public.signoffs (
  room_id    text not null,
  owner_id   text not null,
  status     text not null check (status in ('IN', 'CONCERN', 'WAITING')),
  updated_at timestamptz not null default now(),
  primary key (room_id, owner_id)
);

create table public.briefings (
  key        text primary key,
  text       text not null,
  created_at timestamptz not null default now()
);

create table public.ai_usage (
  day   text primary key,
  calls integer not null default 0
);

alter table public.signal_snapshots enable row level security;
alter table public.signoffs enable row level security;
alter table public.briefings enable row level security;
alter table public.ai_usage enable row level security;

grant select, insert, update, delete on public.signal_snapshots, public.signoffs, public.briefings, public.ai_usage to service_role;

-- Atomic daily counter for the AI spend cap.
create function public.count_ai_call(p_day text) returns integer
language sql
set search_path = public
as $$
  insert into public.ai_usage as u (day, calls) values (p_day, 1)
  on conflict (day) do update set calls = u.calls + 1
  returning calls;
$$;

revoke execute on function public.count_ai_call(text) from public, anon, authenticated;
grant execute on function public.count_ai_call(text) to service_role;
