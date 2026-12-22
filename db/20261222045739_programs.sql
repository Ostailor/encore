-- Keep invitation IDs and organizer ownership out of Realtime's public change feed.
-- The Realtime key is a separate, unguessable venue ID.
create table if not exists encore.programs (
  id text primary key,
  venue_id text unique not null references encore.events(id) on delete cascade,
  owner text not null,
  request_key uuid not null,
  fingerprint text not null,
  details jsonb not null,
  created_at timestamptz not null default now(),
  unique(owner, request_key)
);
create index if not exists programs_recent on encore.programs(created_at);
revoke all on encore.programs from public;
do $$ begin
 if exists(select from pg_roles where rolname='encore_app') then
   grant select,insert on encore.programs to encore_app;
 end if;
end $$;

-- Write-once journal. A cancellation removes the live credential and records
-- the cancelled ticket here in the same transaction, so retries are safe.
create table if not exists encore.activity (
 id bigint generated always as identity primary key,
 event_id text not null references encore.programs(venue_id) on delete cascade,
 order_id uuid not null references encore.holds(id) on delete cascade,
 ticket_id uuid,
 buyer text not null,
 kind text not null check(kind in ('held','released','sold','checked_in','cancelled')),
 occurred_at timestamptz not null default clock_timestamp(),
 seats text[] not null,
 amount integer not null
);
create index if not exists recent_activity on encore.activity (event_id, occurred_at desc);
create unique index if not exists terminal_ticket_action on encore.activity(ticket_id) where ticket_id is not null;
revoke all on encore.activity from public;
do $$ begin
 if exists(select from pg_roles where rolname='encore_app') then
   grant select,insert on encore.activity to encore_app;
   grant usage on sequence encore.activity_id_seq to encore_app;
 end if;
end $$;
