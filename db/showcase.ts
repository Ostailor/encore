import { createHash } from "node:crypto";
import { connection } from "./index";
import { shows } from "../lib/shows";

// A template stays immutable. Copy a single venue and its seed sales only on
// the first reservation or layout edit. A different cookie gets a different copy.
export const showcase = process.env.NEXT_PUBLIC_SHOWCASE === "true";
export const suffixFor = (owner: string) =>
  showcase
    ? "~" + createHash("sha256").update(owner).digest("hex").slice(0, 32)
    : "";
export const visibleId = (id: string) => id.split("~")[0];

export async function venueId(id: string, suffix: string, write = false) {
  if (!suffix) return id;
  const target = id + suffix;
  if (write) {
    // Bound storage without relying on a scheduled function. Never touch
    // catalog templates or active holds during opportunistic cleanup.
    await connection`
      delete from encore.events where id in (
       select id from encore.events e
       where ((id like '%~%' and created_at < now()-interval '30 days')
         or (id like 'lab-%' and created_at < now()-interval '1 hour'))
        and not exists (select 1 from encore.holds h where h.event_id=e.id and h.status='held' and expires_at>now())
       limit 10
      )`;
    await connection`
    with created as (
     insert into encore.events (id,blocks) select ${target},blocks from encore.events where id=${id}
     on conflict do nothing returning id
    )
    insert into encore.tickets (event_id,owner,seat,checked_in)
    select created.id,'sample',t.seat,t.checked_in from created cross join encore.tickets t
    where t.event_id=${id} and t.owner='sample'`;
    return target;
  }
  const [found] =
    await connection`select id from encore.events where id=${target}`;
  return found?.id ?? id;
}

export async function venueIds(suffix: string): Promise<string[]> {
  const base = shows.map((s) => s.id);
  if (!suffix) return base;
  const privateIds =
    await connection`select id from encore.events where id=any(${base.map((id) => id + suffix)}::text[])`;
  const ids = new Set(privateIds.map((r) => r.id));
  return base.map((id) => (ids.has(id + suffix) ? id + suffix : id));
}

// Same admission contract as Redis, backed by the existing free Postgres
// instance so the showcase does not require a separately billed queue.
export async function visit(
  event: string,
  visitor: string,
  action: "queue" | "leave" | "check",
) {
  if (action === "leave") {
    await connection`delete from encore.waitlist where show_id=${event} and visitor=${visitor}`;
    return { admitted: false, position: 0 };
  }
  if (action === "check") {
    const [row] =
      await connection`select admitted from encore.waitlist where show_id=${event} and visitor=${visitor} and last_seen>now()-interval '12 minutes'`;
    return { admitted: !!row?.admitted, position: 0 };
  }
  return connection.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtextextended(${"wait:" + event},0))`;
    await tx`delete from encore.waitlist where show_id=${event}
   and last_seen<now()-(case when admitted then interval '12 minutes' else interval '15 seconds' end)`;
    const [entry] =
      await tx`insert into encore.waitlist(show_id,visitor) values(${event},${visitor})
    on conflict(show_id,visitor) do update set last_seen=now() returning id,admitted,(xmax=0) as fresh`;
    if (entry.admitted) return { admitted: true, position: 0 };
    const [counts] =
      await tx`select count(*) filter(where not admitted and id<=${entry.id})::int as rank,
    count(*) filter(where admitted)::int as active from encore.waitlist where show_id=${event}`;
    if (entry.fresh || counts.rank > 1 || counts.active >= 20)
      return { admitted: false, position: counts.rank };
    await tx`update encore.waitlist set admitted=true where id=${entry.id}`;
    return { admitted: true, position: 0 };
  });
}

// Cross-instance admission limit for the public lab. All other browsing stays
// usable when the live load-test budget is exhausted.
export async function admitRun(visitor: string) {
  return connection.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtextextended('encore:lab',0))`;
    await tx`delete from encore.runs where started<now()-interval '24 hours'`;
    const [r] = await tx`select count(*)::int as total,
    count(*) filter(where visitor=${visitor} and started>now()-interval '1 minute')::int as recent,
    count(*) filter(where started>now()-interval '10 seconds')::int as burst from encore.runs`;
    if (r.total >= 100 || r.recent >= 4 || r.burst >= 2) return false;
    await tx`insert into encore.runs(visitor) values (${visitor})`;
    return true;
  });
}
