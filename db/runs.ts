import { visibleId, venueIds } from "./showcase";
import { randomUUID, randomInt } from "node:crypto";
import { db, connection, reserve, fulfill, InventoryError } from "./index";
import { events } from "./schema";
import { expand } from "./layout";
import { eq } from "drizzle-orm";
import { scenarios, type Scenario, type Frame, type Outcome } from "../lib/lab";

// All figures come from the same consistent read, including historical prices.
export async function sectionStats(id: string) {
  const rows = await connection`
 with sections as (
  select b->>'name' as section, b->>'id' as block
  from encore.events, jsonb_array_elements(blocks) as b where id=${id}
 ), sales as (
  select seat->>'section' as section, count(*)::int as sold,
         sum((seat->>'price')::int)::int as revenue, count(*) filter(where checked_in)::int as scanned
  from encore.tickets where event_id=${id} group by 1
 ), held as (
  select regexp_replace(s,'-[A-Z][0-9]+$','') as block, count(*)::int as quantity
  from encore.holds, unnest(seat_ids) as s
  where event_id=${id} and status='held' and expires_at>statement_timestamp() group by 1
 )
 select section,coalesce(sold,0) as sold,coalesce(revenue,0) as revenue,coalesce(scanned,0) as "checkedIn",coalesce(quantity,0) as held
 from sections left join sales using(section) left join held using(block)`;
  return rows;
}

const control = globalThis as typeof globalThis & { raceRunning?: boolean };
export function runRace(kind: Scenario, buyers: number) {
  if (control.raceRunning)
    return Response.json(
      { error: "A race is in progress. Try again in a moment." },
      { status: 429 },
    );
  if (
    !["hot", "overlap", "sellout"].includes(kind) ||
    ![100, 500, 1000].includes(buyers)
  )
    return Response.json({ error: "Invalid race." }, { status: 400 });
  control.raceRunning = true;
  let disconnected = false;
  const body = new ReadableStream<Uint8Array>({
    cancel() {
      disconnected = true;
    },
    async start(controller) {
      const send = (chunk: Frame) => {
        if (!disconnected)
          controller.enqueue(
            new TextEncoder().encode(JSON.stringify(chunk) + "\n"),
          );
      };
      const id = "lab-" + randomUUID();
      try {
        const capacity = scenarios[kind].seats;
        const blocks = [
          {
            id: "lab",
            name: "Test venue",
            x: 60,
            y: 120,
            cols: Math.min(12, capacity),
            rows: Math.ceil(capacity / 12),
            price: 89,
          },
        ];
        await db.insert(events).values({ id, blocks });
        const seats = expand(blocks);
        // Randomize dispatch order so a low buyer number has no special priority.
        const order = Array.from({ length: buyers }, (_, i) => i);
        for (let i = order.length - 1; i > 0; i--) {
          const j = randomInt(i + 1);
          [order[i], order[j]] = [order[j], order[i]];
        }
        const plans = order.map((index) => {
          const offset = (index % 24) * 3;
          const targets =
            kind === "overlap"
              ? [offset + (Math.floor(index / 24) % 2) * 2, offset + 1]
              : [index % capacity];
          return {
            buyer: index + 1,
            uid: randomUUID(),
            key: randomUUID(),
            cart: targets.map((i) => seats[i].id),
          };
        });
        let batch: Outcome[] = [],
          won = 0,
          errors = 0;
        const start = performance.now();
        await Promise.all(
          plans.map(async ({ buyer, uid, key, cart }) => {
            let result: Outcome["result"];
            try {
              const hold = await reserve(id, uid, cart, key);
              await fulfill(hold.id, uid, hold.total * 100);
              won++;
              result = "won";
            } catch (e) {
              if (
                e instanceof InventoryError &&
                e.message.startsWith("Seat unavailable")
              )
                result = "conflict";
              else {
                errors++;
                result = "error";
              }
            }
            batch.push({
              buyer,
              ms: Math.round((performance.now() - start) * 100) / 100,
              seats: cart.map((s) => s.slice(4)),
              result,
            });
            if (batch.length >= Math.ceil(buyers / 50)) {
              send({ batch });
              batch = [];
            }
          }),
        );
        const elapsed = Math.round((performance.now() - start) * 100) / 100;
        const [audit] = await connection`
    select count(*)::int as tickets,(count(*)-count(distinct seat->>'id'))::int as duplicates,
     (select count(*)::int from encore.holds h where h.event_id=${id}) as orders,
     (select count(*)::int from encore.holds h where h.event_id=${id} and
       (h.status<>'paid' or cardinality(h.seat_ids)<>(select count(*) from encore.tickets t where t.hold_id=h.id and t.owner=h.owner and t.seat->>'id'=any(h.seat_ids)))) as partial
    from encore.tickets where event_id=${id}`;
        const expected = kind === "overlap" ? 24 : capacity;
        const { tickets, duplicates, orders, partial } = audit;
        const verified =
          errors === 0 &&
          won === expected &&
          orders === expected &&
          tickets === expected * (kind === "overlap" ? 2 : 1) &&
          !duplicates &&
          !partial;
        await db.delete(events).where(eq(events.id, id));
        send({
          batch,
          proof: {
            tickets,
            duplicates,
            orders,
            partial,
            expected,
            elapsed,
            verified,
            pool: Number(process.env.ENCORE_DB_POOL ?? 12),
          },
        });
      } catch {
        await db
          .delete(events)
          .where(eq(events.id, id))
          .catch(() => {});
        send({
          batch: [],
          error:
            "The database could not complete the run. Check the server and retry.",
        });
      } finally {
        control.raceRunning = false;
        if (!disconnected) controller.close();
      }
    },
  });
  return new Response(body, {
    headers: {
      "Content-Type": "application/x-ndjson",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    },
  });
}

// The catalog exposes totals and the current buyer's deadline, never seat IDs or other identities.
export async function listings(
  owner: string,
  suffix = "",
  extra: Map<string, string> = new Map(),
) {
  const ids = [...(await venueIds(suffix)), ...extra.keys()];
  const records = await connection`
 select e.id, e.blocks,
  array(select seat->>'id' from encore.tickets where event_id=e.id) as sold,
  array(select unnest(seat_ids) from encore.holds where event_id=e.id and status='held' and expires_at>statement_timestamp()) as held,
  (select max(expires_at) from encore.holds where event_id=e.id and owner=${owner} and status='held' and expires_at>statement_timestamp()) as deadline
 from encore.events e where e.id=any(${ids}::text[])`;
  return Object.fromEntries(
    records.map((r) => {
      const occupied = new Set([...r.held, ...r.sold]);
      const all = expand(r.blocks);
      const available = all.filter((s) => !occupied.has(s.id));
      const tiers = [...new Set(all.map((s) => s.price))]
        .sort((a, b) => a - b)
        .map((price) => ({
          price,
          available: available.filter((s) => s.price === price).length,
        }));
      return [
        extra.get(r.id) ?? visibleId(r.id),
        {
          capacity: all.length,
          available: available.length,
          price: (tiers.find((t) => t.available) || tiers[0]).price,
          tiers,
          expiresAt: r.deadline
            ? new Date(r.deadline).toISOString()
            : undefined,
        },
      ];
    }),
  );
}
