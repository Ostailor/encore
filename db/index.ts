import { readFile } from "node:fs/promises";
import { and, eq, inArray, or, arrayOverlaps, sql, desc } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import type { Block, Seat, Hold, Ticket, Stats } from "../lib/types";
import { shows } from "../lib/shows";
import { events, holds, sales, updates } from "./schema";
import { layout, expand, InventoryError, validatedLayout } from "./layout";
export { InventoryError };

const globalDB = globalThis as typeof globalThis & {
  encoreConnection?: ReturnType<typeof postgres>;
};
export const connection = (globalDB.encoreConnection ??= postgres(
  process.env.DATABASE_URL ?? "",
  {
    prepare: false,
    connect_timeout: 5,
    max: Number(process.env.ENCORE_DB_POOL ?? 12),
    idle_timeout: 20,
    onnotice: () => {},
  },
));
export const db = drizzle(connection);
export async function close() {
  await connection.end();
}
export async function migrate() {
  await connection.unsafe(
    await readFile("db/20261222001258_inventory.sql", "utf8"),
  );
  await connection.unsafe(
    await readFile("db/20261222011935_showcase.sql", "utf8"),
  );
  await connection.unsafe(
    await readFile("db/20261222045739_programs.sql", "utf8"),
  );
}
export async function seed() {
  for (const [index, show] of shows.entries()) {
    await db.transaction(async (tx) => {
      const blocks = layout(show.price);
      const [created] = await tx
        .insert(events)
        .values({ id: show.id, blocks })
        .onConflictDoNothing()
        .returning();
      if (!created) return;
      const seats = expand(blocks).filter(
        (_, i) =>
          i > 1 && (i * 137 + index * 17) % 293 < 65 + ((index * 53) % 117),
      );
      await tx.insert(sales).values(
        seats.map((seat, i) => ({
          eventId: show.id,
          owner: "sample",
          seat: { ...seat, status: "sold" as const },
          checkedIn: i % 7 < 1 + (index % 5),
        })),
      );
    });
  }
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Reservation = typeof holds.$inferSelect;
const active = and(
  eq(holds.status, "held"),
  sql`${holds.expiresAt} > statement_timestamp()`,
);
const expired = "Reservation expired.";

function asHold({ id, eventId, seats, total, expiresAt }: Reservation): Hold {
  return { id, eventId, seats, total, expiresAt: expiresAt.toISOString() };
}
function asTicket({
  id,
  eventId,
  seat,
  holdId,
  checkedIn,
  purchasedAt,
}: typeof sales.$inferSelect): Ticket {
  return {
    id,
    eventId,
    seat,
    holdId: holdId ?? undefined,
    checkedIn,
    purchasedAt: purchasedAt.toISOString(),
  };
}
async function journal(
  tx: Tx,
  kind: "held" | "released" | "sold" | "cancelled" | "checked_in",
  order: { id: string; eventId: string; owner: string; total: number },
  seats: Seat[],
  ticketId?: string,
) {
  if (!order.eventId.startsWith("venue-")) return;
  const names = seats.map(
    (seat) => seat.section + " · " + seat.row + seat.number,
  );
  await tx.execute(sql`insert into encore.activity(event_id,order_id,ticket_id,buyer,kind,seats,amount)
 values (${order.eventId},${order.id},${ticketId ?? null},${order.owner},${kind},array[${sql.join(
   names.map((n) => sql`${n}`),
   sql`,`,
 )}]::text[],${order.total})`);
}

async function signal(tx: Tx, eventId: string) {
  await tx
    .insert(updates)
    .values({ eventId })
    .onConflictDoUpdate({
      target: updates.eventId,
      set: { changed: sql`clock_timestamp()` },
    });
}

// Only a layout change needs an exclusive event lock. All cart mutations
// acquire a compatible share lock first so the layout stays fixed.
async function lockLayout(tx: Tx, eventId: string, mode: "share" | "update") {
  const [event] = await tx
    .select()
    .from(events)
    .where(eq(events.id, eventId))
    .for(mode);
  if (!event) throw new InventoryError("Event unavailable.");
  return event.blocks;
}

async function lockCart(
  tx: Tx,
  eventId: string,
  userId: string,
  seats: string[],
) {
  const blocks = await lockLayout(tx, eventId, "share");
  const keys = [
    `${eventId}:buyer:${userId}`,
    ...seats.map((s) => `${eventId}:seat:${s}`),
  ];
  // Sort the actual 64-bit lock IDs so even a hash collision can only cause
  // extra waiting. An overlapping cart always locks in the same order.
  await tx.execute(sql`
    select pg_advisory_xact_lock(k)
    from (
      select distinct hashtextextended(resource, 0) as k
      from unnest(array[${sql.join(
        keys.map((k) => sql`${k}`),
        sql`,`,
      )}]::text[]) as resources(resource)
      order by k
    ) ordered_keys
  `);
  // Availability and expiry must be checked in a *subsequent* READ COMMITTED
  // statement, which sees any transaction we waited for.
  return blocks;
}

export async function getSeats(
  eventId: string,
  userId: string,
): Promise<{ seats: Seat[]; hold: Hold | null }> {
  return db.transaction(
    async (tx) => {
      const [event] = await tx
        .select()
        .from(events)
        .where(eq(events.id, eventId));
      if (!event) throw new InventoryError("Event unavailable.");
      const seats = expand(event.blocks);
      const reservations = await tx
        .select()
        .from(holds)
        .where(and(eq(holds.eventId, eventId), active));
      const sold = await tx
        .select({ id: sql<string>`${sales.seat}->>'id'` })
        .from(sales)
        .where(eq(sales.eventId, eventId));
      const states = new Map<string, Seat["status"]>();
      for (const h of reservations)
        for (const id of h.seats)
          states.set(id, h.owner === userId ? "mine" : "held");
      for (const { id } of sold) states.set(id, "sold");
      for (const seat of seats)
        seat.status = states.get(seat.id) ?? "available";
      const mine = reservations.find((h) => h.owner === userId);
      return { seats, hold: mine ? asHold(mine) : null };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

export async function reserve(
  eventId: string,
  userId: string,
  seatIds: string[],
  key: string,
): Promise<Hold> {
  if (
    !seatIds.length ||
    seatIds.length > 6 ||
    new Set(seatIds).size !== seatIds.length
  )
    throw new InventoryError("Choose 1 to 6 distinct seats.");
  const seats = seatIds.slice().sort();
  return db.transaction(
    async (tx) => {
      const blocks = await lockCart(tx, eventId, userId, seats);
      const claims = await tx
        .select()
        .from(holds)
        .where(
          and(
            eq(holds.eventId, eventId),
            or(
              and(eq(holds.owner, userId), eq(holds.key, key)),
              and(
                active,
                or(eq(holds.owner, userId), arrayOverlaps(holds.seats, seats)),
              ),
            ),
          ),
        );
      const retry = claims.find((h) => h.owner === userId && h.key === key);
      if (retry) {
        if (JSON.stringify(seats) !== JSON.stringify(retry.seats))
          throw new InventoryError(
            "This request was already used for different seats.",
          );
        return asHold(retry);
      }
      if (claims.some((h) => h.owner === userId))
        throw new InventoryError("Release your current reservation first.");
      const unavailable = "Seat unavailable. Please choose again.";
      if (claims.length) throw new InventoryError(unavailable);
      const [sold] = await tx
        .select({ id: sales.id })
        .from(sales)
        .where(
          and(
            eq(sales.eventId, eventId),
            inArray(sql`${sales.seat}->>'id'`, seats),
          ),
        )
        .limit(1);
      if (sold) throw new InventoryError(unavailable);
      const chosen = expand(blocks).filter((s) => seats.includes(s.id));
      if (chosen.length !== seats.length)
        throw new InventoryError(
          "Venue layout changed. Please reselect seats.",
        );
      const [row] = await tx
        .insert(holds)
        .values({
          eventId,
          owner: userId,
          seats,
          key,
          total: chosen.reduce((sum, s) => sum + s.price, 0),
        })
        .returning();
      if (eventId.startsWith("venue-")) await journal(tx, "held", row, chosen);
      await signal(tx, eventId);
      return asHold(row);
    },
    { isolationLevel: "read committed" },
  );
}

async function lockedHold(tx: Tx, id: string, userId: string) {
  const [record] = await tx
    .select({ eventId: holds.eventId, seats: holds.seats })
    .from(holds)
    .where(and(eq(holds.id, id), eq(holds.owner, userId)));
  if (!record) throw new InventoryError("Reservation not found.");
  const blocks = await lockCart(tx, record.eventId, userId, record.seats);
  const [row] = await tx
    .select({ hold: holds, valid: sql<boolean>`${active}` })
    .from(holds)
    .where(eq(holds.id, id));
  return { ...row, blocks };
}

export async function getHold(id: string, userId: string): Promise<Hold> {
  const [record] = await db
    .select()
    .from(holds)
    .where(and(eq(holds.id, id), eq(holds.owner, userId), active));
  if (!record) throw new InventoryError(expired);
  return asHold(record);
}

export async function release(id: string, userId: string) {
  await db.transaction(
    async (tx) => {
      const { hold, blocks, valid } = await lockedHold(tx, id, userId);
      if (!valid) return;
      if (hold.eventId.startsWith("venue-"))
        await journal(
          tx,
          "released",
          hold,
          expand(blocks).filter((s) => hold.seats.includes(s.id)),
        );
      await tx
        .update(holds)
        .set({ status: "released" })
        .where(eq(holds.id, id));
      await signal(tx, hold.eventId);
    },
    { isolationLevel: "read committed" },
  );
}

export async function fulfill(
  id: string,
  userId: string,
  expectedCents?: number,
): Promise<Ticket[]> {
  return db.transaction(
    async (tx) => {
      const { hold, valid, blocks } = await lockedHold(tx, id, userId);
      if (expectedCents !== undefined && expectedCents !== hold.total * 100)
        throw new InventoryError("Payment amount mismatch.");
      if (hold.status === "paid")
        return (
          await tx
            .select()
            .from(sales)
            .where(eq(sales.holdId, id))
            .orderBy(sales.id)
        ).map(asTicket);
      if (!valid) throw new InventoryError(expired);
      const seats = expand(blocks).filter((s) => hold.seats.includes(s.id));
      if (seats.length !== hold.seats.length) throw new InventoryError(expired);
      await tx.update(holds).set({ status: "paid" }).where(eq(holds.id, id));
      const issued = await tx
        .insert(sales)
        .values(
          seats.map((seat) => ({
            eventId: hold.eventId,
            seat: { ...seat, status: "sold" as const },
            holdId: id,
            owner: userId,
          })),
        )
        .returning();
      if (hold.eventId.startsWith("venue-"))
        await journal(tx, "sold", hold, seats);
      await signal(tx, hold.eventId);
      return issued.sort((a, b) => a.id.localeCompare(b.id)).map(asTicket);
    },
    { isolationLevel: "read committed" },
  );
}
export async function tickets(userId: string): Promise<Ticket[]> {
  return (
    await db
      .select()
      .from(sales)
      .where(eq(sales.owner, userId))
      .orderBy(desc(sales.purchasedAt), sales.id)
  ).map(asTicket);
}
export async function checkIn(
  ticketId: string,
  eventId: string,
): Promise<Ticket> {
  if (eventId.startsWith("venue-"))
    return db.transaction(async (tx) => {
      const [row] = await tx
        .update(sales)
        .set({ checkedIn: true })
        .where(
          and(
            eq(sales.id, ticketId),
            eq(sales.eventId, eventId),
            eq(sales.checkedIn, false),
          ),
        )
        .returning();
      if (!row) {
        const [existing] = await tx
          .select({ id: sales.id })
          .from(sales)
          .where(and(eq(sales.id, ticketId), eq(sales.eventId, eventId)));
        throw new InventoryError(
          existing
            ? "Ticket already checked in."
            : "Invalid ticket for this event.",
        );
      }
      await journal(
        tx,
        "checked_in",
        { id: row.holdId!, eventId, owner: row.owner, total: row.seat.price },
        [row.seat],
        ticketId,
      );
      await signal(tx, eventId);
      return asTicket(row);
    });
  const match = and(eq(sales.id, ticketId), eq(sales.eventId, eventId));
  const [row] = await db
    .update(sales)
    .set({ checkedIn: true })
    .where(and(match, eq(sales.checkedIn, false)))
    .returning();
  if (row) return asTicket(row);
  if ((await db.select({ id: sales.id }).from(sales).where(match)).length)
    throw new InventoryError("Ticket already checked in.");
  throw new InventoryError("Invalid ticket for this event.");
}
export async function stats(
  ids = shows.map((s) => s.id),
  catalog: { id: string }[] = shows,
): Promise<Stats[]> {
  const rows = await db
    .select({
      eventId: events.id,
      blocks: events.blocks,
      sold: sql<number>`count(${sales.id})::int`,
      revenue: sql<number>`coalesce(sum((${sales.seat}->>'price')::int),0)::int`,
      checkedIn: sql<number>`count(*) filter(where ${sales.checkedIn})::int`,
      held: sql<number>`(select coalesce(sum(cardinality(${holds.seats})),0)::int from ${holds} where ${holds.eventId} = ${events.id} and ${active})`,
    })
    .from(events)
    .leftJoin(sales, eq(sales.eventId, events.id))
    .where(inArray(events.id, ids))
    .groupBy(events.id);
  return catalog.flatMap((show, i) =>
    rows
      .filter((row) => row.eventId === ids[i])
      .map((row) => ({
        ...row,
        eventId: show.id,
        capacity: expand(row.blocks).length,
      })),
  );
}

export async function saveLayout(eventId: string, newBlocks: Block[]) {
  const blocks = validatedLayout(newBlocks);
  const proposed = new Map(
    expand(blocks).map((seat) => [seat.id, seat.section]),
  );
  await db.transaction(
    async (tx) => {
      await lockLayout(tx, eventId, "update");
      const pending = await tx
        .select({ id: holds.id })
        .from(holds)
        .where(and(eq(holds.eventId, eventId), active))
        .limit(1);
      if (pending.length)
        throw new InventoryError(
          "Please wait until active reservations expire or complete.",
        );
      const sold = await tx
        .select({ seat: sales.seat })
        .from(sales)
        .where(eq(sales.eventId, eventId));
      if (sold.some(({ seat }) => proposed.get(seat.id) !== seat.section))
        throw new InventoryError(
          "You cannot remove sold seats or rename their sections.",
        );
      await tx.update(events).set({ blocks }).where(eq(events.id, eventId));
      await signal(tx, eventId);
    },
    { isolationLevel: "read committed" },
  );
}

export async function startingPrices(): Promise<Record<string, number>> {
  const rows = await db
    .select()
    .from(events)
    .where(
      inArray(
        events.id,
        shows.map((s) => s.id),
      ),
    );
  return Object.fromEntries(
    rows.map((e) => [e.id, Math.min(...e.blocks.map((b) => b.price))]),
  );
}

// Only published demo tickets can be returned. Deleting the unscanned row
// competes directly with the scanner's conditional UPDATE. Neither path can
// claim a ticket that the other path has already consumed.
export async function cancelTicket(
  id: string,
  eventId: string,
  userId: string,
) {
  if (!eventId.startsWith("venue-"))
    throw new InventoryError("This ticket cannot be returned.");
  return db.transaction(
    async (tx) => {
      const match = and(
        eq(sales.id, id),
        eq(sales.owner, userId),
        eq(sales.eventId, eventId),
      );
      const [item] = await tx
        .select({ seat: sales.seat })
        .from(sales)
        .where(match);
      if (item) await lockCart(tx, eventId, userId, [item.seat.id]);
      const [row] = await tx
        .delete(sales)
        .where(and(match, eq(sales.checkedIn, false)))
        .returning();
      if (!row) {
        const [cancelled] = await tx.execute(
          sql`select id from encore.activity where ticket_id=${id} and event_id=${eventId} and buyer=${userId} and kind='cancelled'`,
        );
        if (cancelled) return;
        throw new InventoryError(
          item
            ? "A checked-in ticket cannot be cancelled."
            : "Ticket not found in this wallet.",
        );
      }
      await journal(
        tx,
        "cancelled",
        { id: row.holdId!, eventId, owner: userId, total: row.seat.price },
        [row.seat],
        id,
      );
      await signal(tx, eventId);
    },
    { isolationLevel: "read committed" },
  );
}
