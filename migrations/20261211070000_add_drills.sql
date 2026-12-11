-- The live fire drill's state, one row per room. Server-owned like the other tables.
create table public.drills (
  room_id    text primary key,
  state      jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.drills enable row level security;

grant select, insert, update, delete on public.drills to service_role;
