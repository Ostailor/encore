// This deliberately exercises the same Drizzle functions used by the HTTP API.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import postgres from "postgres";
import { shows } from "../lib/shows";

async function race() {
  const target = new URL(process.env.DATABASE_URL!);
  assert.ok(
    ["localhost", "127.0.0.1"].includes(target.hostname),
    "Use a local PostgreSQL server.",
  );
  const dbName = "encore_race_" + randomUUID().replaceAll("-", "");
  const admin = postgres(target.href, { max: 1 });
  try {
    await admin.unsafe("create database " + dbName);
    target.pathname = "/" + dbName;
    process.env.DATABASE_URL = target.href;
    const count = 100;
    // Leave one connection free to buy another seat while 100 are blocked.
    process.env.ENCORE_DB_POOL = String(count + 1);
    const db = await import("../db");
    const barrier = postgres(target.href, { max: 1 });
    try {
      await db.migrate();
      await db.seed();
      const eventId = shows[0].id;
      const free = (await db.getSeats(eventId, "observer")).seats.filter(
        (s) => s.status === "available",
      );
      const seat = free[0];
      const users = Array.from({ length: count }, () => ({
        id: randomUUID(),
        key: randomUUID(),
      }));
      async function buy(user: (typeof users)[number]) {
        const hold = await db.reserve(eventId, user.id, [seat.id], user.key);
        const tickets = await db.fulfill(hold.id, user.id, seat.price * 100);
        return { user, hold, tickets };
      }

      // Wait for *all* 100 distinct backends to contend before dropping the gate.
      // The observer queries outside the gate transaction for fresh activity stats.
      let pending:
        | Promise<PromiseSettledResult<Awaited<ReturnType<typeof buy>>>[]>
        | undefined;
      let waiting = 0;
      let start = 0;
      const seatKey = `${eventId}:seat:${seat.id}`;
      const blockedBuyers = async () => {
        const [activity] =
          await admin`select count(*)::int as n from pg_stat_activity
          where datname=${dbName} and wait_event_type='Lock' and wait_event='advisory'
          and query ilike '%pg_advisory_xact_lock%'`;
        return Number(activity.n);
      };
      await barrier.begin(async (gate) => {
        await gate`select pg_advisory_xact_lock(hashtextextended(${seatKey},0))`;
        pending = Promise.allSettled(users.map(buy));
        const deadline = Date.now() + 15000;
        while (waiting < count && Date.now() < deadline) {
          waiting = await blockedBuyers();
          if (waiting < count) await delay(20);
        }
        if (waiting === count) {
          // A coarse event lock would block this unrelated checkout. Keep the
          // first 100 sessions waiting until the other purchase has committed.
          const other = free[2];
          const otherBuyer = randomUUID();
          const deadline = AbortSignal.timeout(5000);
          const checkout = async () => {
            const hold = await db.reserve(
              eventId,
              otherBuyer,
              [other.id],
              randomUUID(),
            );
            return db.fulfill(hold.id, otherBuyer, other.price * 100);
          };
          const [issued] = await Promise.race([
            checkout(),
            new Promise<never>((_, reject) =>
              deadline.addEventListener("abort", () =>
                reject(new Error("Unrelated seat purchase blocked.")),
              ),
            ),
          ]);
          assert.equal(issued.seat.id, other.id);
          assert.equal(await blockedBuyers(), count);
          console.log(
            `Independent checkout committed on ${other.id} while ${count} buyers waited on ${seat.id}.`,
          );
        }
        start = performance.now();
      });
      const results = await pending!;
      const elapsedMs = Math.round(performance.now() - start);
      const winners = results.flatMap((r) =>
        r.status === "fulfilled" ? [r.value] : [],
      );
      const conflicts = results.filter(
        (r) =>
          r.status === "rejected" &&
          r.reason instanceof db.InventoryError &&
          r.reason.message === "Seat unavailable. Please choose again.",
      );
      for (const result of results)
        if (result.status === "rejected" && !conflicts.includes(result))
          throw result.reason;
      assert.equal(
        waiting,
        count,
        "Insufficient simultaneous database sessions. Set max_connections=160.",
      );
      assert.equal(winners.length, 1);
      assert.equal(conflicts.length, 99);
      const winner = winners[0];
      assert.equal(winner.tickets.length, 1);
      const [ticket] = winner.tickets;
      assert.equal(ticket.seat.id, seat.id);
      const [persisted] = await barrier`select
       (select count(*)::int from encore.holds where event_id=${eventId} and ${seat.id}=any(seat_ids)) as holds,
       (select count(*)::int from encore.tickets where event_id=${eventId} and seat->>'id'=${seat.id}) as issued`;
      assert.equal(persisted.holds, 1);
      assert.equal(persisted.issued, 1);
      console.log({
        eventId,
        seat: seat.id,
        waiting,
        winners: winners.length,
        conflicts: conflicts.length,
        ...persisted,
        elapsedMs,
      });

      // Same payment delivered repeatedly, then simultaneous admissions.
      const replays = await Promise.all(
        Array.from({ length: 10 }, () => buy(winner.user)),
      );
      for (const replay of replays) assert.deepEqual(replay, winner);
      const scans = await Promise.allSettled(
        Array.from({ length: 10 }, () => db.checkIn(ticket.id, eventId)),
      );
      assert.equal(scans.filter((r) => r.status === "fulfilled").length, 1);
      for (const scan of scans)
        if (scan.status === "rejected")
          assert.match(scan.reason.message, /already checked in/);

      // A conflicting cart must leave every other seat unclaimed.
      await assert.rejects(
        db.reserve(eventId, "guest", [seat.id, free[1].id], randomUUID()),
        /Seat unavailable/,
      );
      const newHold = await db.reserve(
        eventId,
        "guest",
        [free[1].id],
        randomUUID(),
      );
      await assert.rejects(
        db.fulfill(newHold.id, "guest", 1),
        /Payment amount mismatch/,
      );
      const blocks = (await db.stats())[0].blocks;
      await assert.rejects(
        db.saveLayout(eventId, blocks),
        /active reservations/,
      );
      await barrier`update encore.holds set expires_at=now()-interval '1 second' where id=${newHold.id}`;
      await assert.rejects(
        db.fulfill(newHold.id, "guest"),
        /Reservation expired/,
      );
      await assert.rejects(
        db.saveLayout(eventId, blocks.slice(1)),
        /sold seats/,
      );
      await db.saveLayout(
        eventId,
        blocks.map((b) => ({ ...b, y: b.y + 1 })),
      );
      // Separate carts from the same buyer must contend even on disjoint seats.
      const sameBuyer = randomUUID();
      const attempts = await Promise.allSettled(
        free
          .slice(3, 13)
          .map((s) => db.reserve(eventId, sameBuyer, [s.id], randomUUID())),
      );
      assert.equal(attempts.filter((r) => r.status === "fulfilled").length, 1);
      for (const attempt of attempts) {
        if (attempt.status === "rejected") {
          assert.match(
            attempt.reason.message,
            /Release your current reservation/,
          );
        } else {
          await db.release(attempt.value.id, sameBuyer);
        }
      }

      // Hold a conflicting seat lock across the expiry boundary. Fulfillment
      // must re-read the hold once it acquires the lock.
      const late = await db.reserve(
        eventId,
        "late",
        [free[1].id],
        randomUUID(),
      );
      let delayed: Promise<void> | undefined;
      await barrier.begin(async (gate) => {
        const key = `${eventId}:seat:${free[1].id}`;
        await gate`select pg_advisory_xact_lock(hashtextextended(${key},0))`;
        delayed = assert.rejects(
          db.fulfill(late.id, "late"),
          /Reservation expired/,
        );
        const deadline = Date.now() + 5000;
        while ((await blockedBuyers()) === 0 && Date.now() < deadline)
          await delay(20);
        assert.equal(await blockedBuyers(), 1);
        await gate`update encore.holds set expires_at=now()-interval '1 second' where id=${late.id}`;
      });
      await delayed;
      assert.deepEqual(await db.tickets("late"), []);
      console.log(
        "Passed replay, concurrent scans, cart atomicity, buyer isolation, expiry during lock wait and layout checks.",
      );
    } finally {
      await Promise.all([db.close(), barrier.end()]);
    }
  } finally {
    await admin.unsafe("drop database if exists " + dbName + " with (force)");
    await admin.end();
  }
}
race().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
