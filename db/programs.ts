import { createHash, randomUUID } from "node:crypto";
import { connection, InventoryError } from "./index";
import { validatedLayout } from "./layout";
import { shows } from "../lib/shows";
import type { Show, Guest } from "../lib/types";

type Program = { details: Show; venue_id: string; owned: boolean };
const toShow = (row: Program): Show => ({
  ...row.details,
  channel: row.venue_id,
  owned: row.owned,
});
export function customId(id: unknown): id is string {
  return (
    typeof id === "string" &&
    /^show-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id)
  );
}
function field(value: unknown, label: string, min: number, max: number) {
  if (
    typeof value !== "string" ||
    /[\u0000-\u001f]/.test(value) ||
    value.trim().length < min ||
    value.trim().length > max
  )
    throw new InventoryError("Check the " + label + ".");
  return value.trim();
}

export async function publish(owner: string, input: Record<string, unknown>) {
  const { key, blocks } = input;
  if (
    typeof key !== "string" ||
    !customId("show-" + key) ||
    !Array.isArray(blocks) ||
    blocks.some((b) => !b || typeof b !== "object")
  )
    throw new InventoryError("Invalid event request.");
  const sections = validatedLayout(blocks);
  if (
    sections.some((b) => b.price > 500) ||
    sections.reduce((sum, b) => sum + b.rows * b.cols, 0) > 300
  )
    throw new InventoryError(
      "Choose up to 300 seats and prices from $1 to $500.",
    );
  const values = {
    title: field(input.title, "title", 2, 50),
    subtitle: field(input.subtitle ?? "", "subtitle", 0, 70),
    city: field(input.city, "city", 2, 40),
    venue: field(input.venue, "venue", 2, 60),
    date: field(input.date, "start time", 16, 16),
    category: field(input.category, "category", 2, 25),
    image: field(input.image, "cover", 3, 80),
  };
  if (
    !shows.some((s) => s.category === values.category) ||
    !shows.some((s) => s.image === values.image)
  )
    throw new InventoryError("Choose an available category and cover.");
  const local = new Date(values.date + ":00Z");
  if (
    !Number.isFinite(local.getTime()) ||
    local.toISOString().slice(0, 16) !== values.date
  )
    throw new InventoryError("Enter a valid date and time.");
  const fingerprint = createHash("sha256")
    .update(JSON.stringify([values, sections]))
    .digest("hex");
  return connection.begin(async (tx) => {
    // Serialize a creator's requests, including a retry after a lost response.
    await tx`select pg_advisory_xact_lock(hashtextextended(${"publish:" + owner},0))`;
    const [previous] = await tx<
      (Program & { fingerprint: string })[]
    >`select details,venue_id,true as owned,fingerprint from encore.programs where owner=${owner} and request_key=${key}`;
    if (previous) {
      if (previous.fingerprint !== fingerprint)
        throw new InventoryError(
          "This request has already published a different show.",
        );
      return toShow(previous);
    }
    const [timing] = await tx`
    with selected as (select ${values.date}::timestamp at time zone 'America/New_York' as starts)
    select extract(epoch from starts)*1000 as epoch, starts>now() and starts<now()+interval '2 years'
        and (starts at time zone 'America/New_York')=${values.date}::timestamp as valid,
        (select count(*) from encore.programs where owner=${owner} and created_at>now()-interval '1 day') as total from selected`;
    if (!timing.valid)
      throw new InventoryError(
        "Choose a future New York time within the next two years.",
      );
    if (+timing.total >= 12)
      throw new InventoryError(
        "The demo allows 12 new shows per organizer each day.",
      );
    const channel = "venue-" + randomUUID();
    const details: Show = {
      ...values,
      id: "show-" + randomUUID(),
      date: new Date(Number(timing.epoch)).toISOString(),
      price: Math.min(...sections.map((b) => b.price)),
      published: true,
      demand: false,
    };
    await tx`insert into encore.events(id,blocks) values(${channel},${JSON.stringify(sections)}::jsonb)`;
    await tx`insert into encore.programs (id,venue_id,owner,request_key,fingerprint,details) values (${details.id},${channel},${owner},${key},${fingerprint},${JSON.stringify(details)}::jsonb)`;
    return { ...details, owned: true, channel };
  });
}

export async function program(id: string, owner: string) {
  const [row] = await connection<
    Program[]
  >`select details,venue_id,owner=${owner} as owned from encore.programs where id=${id}`;
  return row ? toShow(row) : undefined;
}

// No public event directory. A visitor must have an invitation, a reservation,
// a ticket or the organizer session. Inventory keys alone don't grant access.
export async function catalog(
  owner: string,
  invited?: unknown,
  onlyOwned = false,
) {
  const ids = (Array.isArray(invited) ? invited : [invited])
    .slice(0, 40)
    .filter(customId);
  const rows = await connection<
    Program[]
  >`select p.details,p.venue_id,p.owner=${owner} as owned
 from encore.programs p where p.owner=${owner} or (${!onlyOwned} and
 (p.id=any(${ids}::text[]) or p.venue_id in
  (select event_id from encore.holds where owner=${owner} and status='held' and expires_at>now()
   union select event_id from encore.tickets where owner=${owner})))
 order by p.created_at desc`;
  return rows.map(toShow);
}

export async function guests(venue: string, owner: string): Promise<Guest[]> {
  const rows =
    await connection`select t.id,t.seat,t.checked_in,t.hold_id,t.purchased_at
 from encore.tickets t join encore.programs p on t.event_id=p.venue_id
 where p.venue_id=${venue} and p.owner=${owner} order by t.purchased_at desc,t.id`;
  return rows.map((r) => ({
    id: r.id,
    seat: r.seat,
    order: r.hold_id,
    checkedIn: r.checked_in,
    purchasedAt: new Date(r.purchased_at).toISOString(),
  }));
}

// Expiry is a database-time state transition. Derive it from the deadline so
// a worker never has to wake up to turn an inactive reservation into an entry.
export async function activity(venue: string, owner: string) {
  const rows = await connection`
 with history as (
  select a.id::text, a.kind,a.occurred_at as at,a.seats,a.amount,a.order_id as "order"
   from encore.activity a join encore.programs p on p.venue_id=a.event_id
   where a.event_id=${venue} and p.owner=${owner}
  union all
  select 'expiry-'||a.id, 'expired', h.expires_at,a.seats,a.amount,a.order_id
   from encore.activity a join encore.holds h on h.id=a.order_id
   join encore.programs p on p.venue_id=a.event_id
   where a.event_id=${venue} and p.owner=${owner} and a.kind='held'
    and h.expires_at<=statement_timestamp() and h.status='held'
 )
 select * from history order by at desc, id desc limit 50`;
  return rows.map((r) => ({ ...r, at: new Date(r.at).toISOString() }));
}
