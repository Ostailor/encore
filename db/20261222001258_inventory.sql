-- Only event invalidations are exposed to browsers. All other tables are
-- accessible exclusively to the application through its direct SQL connection.
create schema if not exists encore;
revoke all on schema encore from public;

create table if not exists encore.events (
  id text primary key,
  blocks jsonb not null
);

create table if not exists encore.holds (
  id uuid primary key default gen_random_uuid(),
  event_id text not null references encore.events(id) on delete cascade,
  owner text not null,
  request_key text not null,
  seat_ids text[] not null check (cardinality(seat_ids) between 1 and 6),
  total integer not null check (total > 0),
  expires_at timestamptz not null default clock_timestamp() + interval '5 minutes',
  status text not null default 'held' check (status in ('held','released','paid')),
  unique (event_id, owner, request_key)
);
create index if not exists holds_by_expiry on encore.holds(event_id,expires_at) where status = 'held';

create table if not exists encore.tickets (
  id uuid primary key default gen_random_uuid(),
  event_id text not null references encore.events(id) on delete cascade,
  owner text not null,
  hold_id uuid references encore.holds(id) on delete cascade,
  seat jsonb not null,
  checked_in boolean not null default false,
  purchased_at timestamptz not null default statement_timestamp()
);
create unique index if not exists one_ticket_per_seat on encore.tickets(event_id, (seat->>'id'));
create index if not exists tickets_by_owner on encore.tickets(owner, purchased_at desc);
create index if not exists tickets_by_hold on encore.tickets(hold_id);

create table if not exists public.seat_updates (
  event_id text primary key references encore.events(id) on delete cascade,
  changed timestamptz not null default clock_timestamp()
);
alter table public.seat_updates enable row level security;
do $$
begin
  if exists(select from pg_roles where rolname = 'anon') then
    revoke all on public.seat_updates from anon;
    grant select on public.seat_updates to anon;
    drop policy if exists read_seat_updates on public.seat_updates;
    create policy read_seat_updates on public.seat_updates for select to anon using (true);
  end if;
  if exists(select from pg_publication where pubname = 'supabase_realtime') and
     not exists(select from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'seat_updates') then
    alter publication supabase_realtime add table public.seat_updates;
  end if;
end $$;
