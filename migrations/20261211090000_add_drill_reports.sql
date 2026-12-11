-- Finished fire drills, kept as evidence. Read and written only by the server (service_role).
create table if not exists public.drill_reports (
  id text primary key,
  room_id text not null,
  finished_at timestamptz not null,
  verdict text not null,
  report jsonb not null
);
create index if not exists drill_reports_room_finished on public.drill_reports (room_id, finished_at desc);
alter table public.drill_reports enable row level security;
grant select, insert, update, delete on public.drill_reports to service_role;
