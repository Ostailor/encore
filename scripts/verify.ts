// Integration tests run against a disposable local DB with no external payments.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import postgres from "postgres";
import Stripe from "stripe";
import type { Seat, Hold, Ticket } from "../lib/types";
import { shows } from "../lib/shows";

async function verify() {
  const target = new URL(process.env.DATABASE_URL!);
  assert.ok(
    ["localhost", "127.0.0.1"].includes(target.hostname),
    "Use local PostgreSQL.",
  );
  const dbName = "encore_test_" + randomUUID().replaceAll("-", "");
  const admin = postgres(target.toString(), { max: 1 });
  const port = 3156;
  const base = "http://127.0.0.1:" + port;
  const password = randomUUID();
  const secret = "whsec_" + randomUUID();
  const key = "rk_test_" + randomUUID();
  const eventId = shows[0].id;
  let server: ReturnType<typeof spawn> | undefined;
  let sql: ReturnType<typeof postgres> | undefined;
  try {
    await admin.unsafe("create database " + dbName);
    target.pathname = "/" + dbName;
    process.env.DATABASE_URL = target.toString();
    const db = await import("../db");
    await db.migrate();
    await db.seed();
    await db.close();
    sql = postgres(target.toString(), { max: 1 });
    server = spawn(
      process.execPath,
      [
        "node_modules/next/dist/bin/next",
        "start",
        "-H",
        "127.0.0.1",
        "-p",
        String(port),
      ],
      {
        stdio: "inherit",
        env: {
          ...process.env,
          APP_URL: base,
          DEMO_MODE: "false",
          ORGANIZER_PASSWORD: password,
          SESSION_SECRET: randomUUID(),
          STRIPE_SECRET_KEY: key,
          STRIPE_WEBHOOK_SECRET: secret,
        },
      },
    );
    for (let i = 0; i < 60; i++) {
      if (await fetch(base).catch(() => false)) break;
      await new Promise((r) => setTimeout(r, 250));
    }
    function browser() {
      let cookie = "";
      return async function request<T = unknown>(
        action: string,
        body: object = {},
        status = 200,
      ) {
        const response = await fetch(base + "/api/" + action, {
          method: "POST",
          headers: { cookie, "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        cookie = response.headers.get("set-cookie")?.split(";")[0] || cookie;
        assert.equal(
          response.status,
          status,
          action + " returned " + response.status,
        );
        return response.json() as Promise<T>;
      };
    }
    const a = browser(),
      b = browser(),
      staff = browser();
    await a("stats", {}, 403);
    await a("sectionStats", { eventId }, 403);
    await a("race", { kind: "hot", buyers: 100 }, 403);
    await staff("login", { password });
    await staff("stats");
    const { seats } = await a<{ seats: Seat[] }>("seats", { eventId });
    const seatIds = seats
      .filter((s) => s.status === "available")
      .slice(0, 2)
      .map((s) => s.id);
    const body = { eventId, seatIds, key: randomUUID() };
    const hold = await a<Hold>("reserve", body);
    assert.equal((await a<Hold>("reserve", body)).id, hold.id);
    await b("reserve", { ...body, key: randomUUID() }, 409);
    await b("release", { id: hold.id }, 409);
    assert.equal(
      (await b<{ seats: Seat[] }>("seats", { eventId })).seats.find(
        (s) => s.id === seatIds[0],
      )?.status,
      "held",
    );
    console.log(
      "✓ Role checks, ownership, conflicting reservations and idempotent retries",
    );
    const listings =
      await a<Record<string, { expiresAt?: string }>>("listings");
    assert.equal(listings[eventId].expiresAt, hold.expiresAt);
    assert.equal(
      (await b<typeof listings>("listings"))[eventId].expiresAt,
      undefined,
    );
    const sections = await staff<{ held: number }[]>("sectionStats", {
      eventId,
    });
    assert.equal(
      sections.reduce((sum, x) => sum + x.held, 0),
      2,
    );
    const [{ owner }] =
      await sql`select owner from encore.holds where id=${hold.id}`;
    const stripe = new Stripe(key);
    const payload = JSON.stringify({
      id: "evt_fixture",
      object: "event",
      type: "checkout.session.completed",
      livemode: false,
      data: {
        object: {
          metadata: { app: "encore", hold: hold.id, owner },
          currency: "usd",
          amount_total: hold.total * 100,
          payment_status: "paid",
        },
      },
    });
    const send = (signature: string) =>
      fetch(base + "/api/webhook", {
        method: "POST",
        headers: { "stripe-signature": signature },
        body: payload,
      });
    assert.equal((await send("wrong")).status, 400);
    const sig = stripe.webhooks.generateTestHeaderString({ payload, secret });
    await Promise.all(
      [1, 2, 3].map(async () => assert.equal((await send(sig)).status, 200)),
    );
    const tickets = await a<Ticket[]>("tickets");
    assert.equal(tickets.length, 2);
    assert.deepEqual(await b("tickets"), []);
    assert.equal(tickets[0].holdId, hold.id);
    const ticketId = tickets[0].id;
    await staff("checkIn", { ticketId, eventId: shows[1].id }, 409);
    await staff("checkIn", { ticketId, eventId });
    await staff("checkIn", { ticketId, eventId }, 409);
    console.log(
      "✓ Webhook verification, concurrent replay, wallet isolation and single-use check-in",
    );
    const extra = seats
      .filter((s) => s.status === "available")
      .slice(2, 3)
      .map((s) => s.id);
    const expired = await b<Hold>("reserve", {
      eventId,
      seatIds: extra,
      key: randomUUID(),
    });
    await sql`update encore.holds set expires_at=now()-interval '1 second' where id=${expired.id}`;
    await a("reserve", { eventId, seatIds: extra, key: randomUUID() });
    const demand = shows.find((s) => s.demand)!.id;
    await b("seats", { eventId: demand }, 403);
    assert.equal(
      (await b<{ admitted: boolean }>("queue", { eventId: demand })).admitted,
      false,
    );
    assert.equal(
      (await b<{ admitted: boolean }>("queue", { eventId: demand })).admitted,
      true,
    );
    await b("seats", { eventId: demand });
    await b("leave", { eventId: demand });
    await b("seats", { eventId: demand }, 403);
    await staff("logout");
    await staff("stats", {}, 403);
    console.log(
      "✓ Section totals, hold privacy, expiry, queue admission, exit and staff logout",
    );
  } finally {
    if (server && server.exitCode === null) {
      server.kill();
      await once(server, "exit");
    }
    await sql?.end();
    await admin.unsafe("drop database if exists " + dbName + " with (force)");
    await admin.end();
  }
}
verify().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
