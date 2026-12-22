-- Private infrastructure for the public, browser-isolated portfolio demo.
alter table encore.events add column if not exists created_at timestamptz not null default now();
create table if not exists encore.waitlist (
  id bigint generated always as identity primary key,
  show_id text not null,
  visitor text not null,
  last_seen timestamptz not null default now(),
  admitted boolean not null default false,
  unique(show_id, visitor)
);
create table if not exists encore.runs (
  visitor text not null,
  started timestamptz not null default now()
);
create index if not exists runs_started on encore.runs(started);
-- Configure a separate login out of band. Never grant browser roles inventory access.
do $$ begin
 if exists(select from pg_roles where rolname='encore_app') then
  grant usage on schema encore to encore_app;
  grant select,insert,update,delete on all tables in schema encore to encore_app;
  grant usage on all sequences in schema encore to encore_app;
  grant select,insert,update on public.seat_updates to encore_app;
  drop policy if exists encore_server_signals on public.seat_updates;
  create policy encore_server_signals on public.seat_updates for all to encore_app using(true) with check(true);
 end if;
end $$;
