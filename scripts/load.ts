// Local-only production HTTP benchmark. Each simulated buyer has a signed guest
// cookie and a dedicated preconnected socket. Never target a deployed server.
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { writeFile } from "node:fs/promises";
import { Agent, request } from "node:http";
import { cpus } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import postgres from "postgres";
import { shows } from "../lib/shows";
import type { Hold, Seat, Ticket } from "../lib/types";

const smoke = process.argv.includes("--smoke");
const record = process.argv.includes("--record");
assert(!(smoke && record), "Only record full runs");
const ramp = smoke ? [10, 100] : [25, 100, 250, 500, 1000];
const port = 3166;
const origin = "http://127.0.0.1:" + port;
const eventId = shows.find((s) => !s.demand)!.id;
const round = (n: number) => Math.round(n * 100) / 100;
type Sql = ReturnType<typeof postgres>;
type Kind = "hot" | "overlap" | "sellout";
type Order = { owner: string; key: string; seats: string[]; total: number };

class Buyer {
  readonly agent = new Agent({ keepAlive: true, maxSockets: 1 });
  cookie = "";

  get owner() {
    return this.cookie.split("=")[1].split(".")[0];
  }

  async post<T>(
    action: string,
    body: object = {},
    conflict?: string,
    onSent?: () => void,
  ) {
    const payload = JSON.stringify(body);
    return new Promise<T | null>((resolve, reject) => {
      const req = request(
        origin + "/api/" + action,
        {
          agent: this.agent,
          method: "POST",
          signal: AbortSignal.timeout(60_000),
          headers: {
            "Content-Type": "application/json",
            "Content-Length": Buffer.byteLength(payload),
            cookie: this.cookie,
            origin,
          },
        },
        async (res) => {
          try {
            let text = "";
            res.setEncoding("utf8");
            for await (const chunk of res) text += chunk;
            if (res.headers["set-cookie"])
              this.cookie = res.headers["set-cookie"][0].split(";")[0];
            const result = JSON.parse(text);
            if (conflict && res.statusCode === 409 && result.error === conflict)
              resolve(null);
            else {
              assert.equal(
                res.statusCode,
                200,
                action +
                  " returned " +
                  res.statusCode +
                  " " +
                  text.slice(0, 180),
              );
              if (conflict)
                assert(
                  result && typeof result === "object",
                  "Missing success response",
                );
              resolve(result);
            }
          } catch (e) {
            reject(e);
          }
        },
      );
      req.on("error", reject);
      if (onSent) req.once("finish", onSent);
      req.end(payload);
    });
  }
}

// Confirm the actual persisted assignments against each successful response,
// including exact seat sets, prices, customer, hold and owner-scoped request key.
async function audit(sql: Sql, expected: Map<string, Order>) {
  const holds =
    await sql`select id,owner,request_key,seat_ids,total,status from encore.holds where event_id=${eventId}`;
  const issued =
    await sql`select id,owner,hold_id,seat->>'id' as seat_id,(seat->>'price')::int as price
    from encore.tickets where event_id=${eventId}`;
  assert.equal(holds.length, expected.size, "Unexpected hold count");
  const byHold = new Map<string, (typeof issued)[number][]>();
  for (const t of issued) {
    const rows = byHold.get(t.hold_id) ?? [];
    rows.push(t);
    byHold.set(t.hold_id, rows);
  }
  assert.equal(byHold.size, expected.size);
  for (const h of holds) {
    const e = expected.get(h.id);
    assert(e, "Unaccounted hold");
    assert.equal(h.status, "paid");
    assert.equal(h.owner, e.owner);
    assert.equal(h.total, e.total);
    assert.equal(h.request_key, e.key);
    assert.deepEqual([...h.seat_ids].sort(), e.seats);
    const rows = byHold.get(h.id)!;
    assert(rows.every((t) => t.owner === e.owner));
    assert.deepEqual(
      rows.map((t) => t.seat_id).sort(),
      e.seats,
      "Partial or incorrect cart",
    );
    assert.equal(
      rows.reduce((sum, t) => sum + t.price, 0),
      e.total,
    );
  }
  const duplicates = issued.length - new Set(issued.map((t) => t.seat_id)).size;
  assert.equal(duplicates, 0, "Duplicate tickets");
  return { tickets: issued.length, duplicates, holds: holds.length };
}

async function burst(kind: Kind, clients: Buyer[], seats: Seat[], sql: Sql) {
  await sql`truncate encore.holds, encore.tickets cascade`;
  const groups = Math.floor(seats.length / 3);
  // Each triplet has competing carts [A,B] and [C,B], making the expected
  // outcome independent of scheduler order. Exactly one cart must clear.
  const plans = clients.map((client, i) => {
    const start = (i % groups) * 3;
    const cart =
      kind === "hot"
        ? [seats[0]]
        : kind === "sellout"
          ? [seats[i % seats.length]]
          : [seats[start + (Math.floor(i / groups) % 2) * 2], seats[start + 1]];
    return {
      client,
      body: { eventId, seatIds: cart.map((s) => s.id), key: randomUUID() },
      total: cart.reduce((sum, s) => sum + s.price, 0),
    };
  });
  const buyers = clients.length;
  const results: { ms: number; won: number }[] = [];
  const expected = new Map<string, Order>();
  let inFlight = 0,
    peakInFlight = 0,
    firstResponse = Infinity,
    lastSent = 0;
  const start = performance.now();
  await Promise.all(
    plans.map(async ({ client, body, total }) => {
      const hold = await client.post<Hold>(
        "reserve",
        body,
        "Seat unavailable. Please choose again.",
        () => {
          lastSent = performance.now() - start;
          peakInFlight = Math.max(peakInFlight, ++inFlight);
        },
      );
      firstResponse = Math.min(firstResponse, performance.now() - start);
      inFlight--;
      if (hold) {
        assert.equal(hold.total, total);
        assert.deepEqual([...hold.seats].sort(), [...body.seatIds].sort());
        await client.post("checkout", { id: hold.id });
        expected.set(hold.id, {
          owner: client.owner,
          key: body.key,
          seats: [...body.seatIds].sort(),
          total,
        });
      }
      results.push({
        ms: performance.now() - start,
        won: hold ? body.seatIds.length : 0,
      });
    }),
  );
  const elapsedMs = results.at(-1)!.ms;
  assert.equal(peakInFlight, buyers, "Not all requests were in flight at once");
  const persisted = await audit(sql, expected);
  const winners = results.filter((r) => r.won).length;
  assert.equal(
    winners,
    kind === "hot" ? 1 : kind === "overlap" ? groups : seats.length,
  );
  assert.equal(persisted.tickets, kind === "overlap" ? 2 * winners : winners);
  const [firstOrder] = expected.values();
  const wallet = await clients
    .find((c) => c.owner === firstOrder.owner)!
    .post<Ticket[]>("tickets");
  assert.deepEqual(wallet!.map((t) => t.seat.id).sort(), firstOrder.seats);
  const timeline = [{ ms: 0, winners: 0, conflicts: 0, tickets: 0 }];
  let wins = 0,
    tickets = 0;
  for (const [i, r] of results.entries()) {
    wins += Number(r.won > 0);
    tickets += r.won;
    if (r.ms - timeline.at(-1)!.ms >= 25 || i === buyers - 1)
      timeline.push({
        ms: round(r.ms),
        winners: wins,
        conflicts: i + 1 - wins,
        tickets,
      });
  }
  const p = (n: number) => round(results[Math.ceil((n * buyers) / 100) - 1].ms);
  const metrics = {
    kind,
    buyers,
    winners,
    conflicts: buyers - winners,
    ...persisted,
    requests: buyers + winners,
    peakInFlight,
    firstResponseMs: round(firstResponse),
    lastSentMs: round(lastSent),
    elapsedMs: round(elapsedMs),
    buyersPerSecond: round((1000 * buyers) / elapsedMs),
    p50Ms: p(50),
    p95Ms: p(95),
    p99Ms: p(99),
    maxMs: p(100),
  };
  console.log(JSON.stringify(metrics));
  return { ...metrics, timeline };
}

async function collisions(clients: Buyer[], seat: Seat, sql: Sql) {
  await sql`truncate encore.holds, encore.tickets cascade`;
  const original = clients[0].cookie;
  const cookies = clients.map((c) => c.cookie);
  const body = { eventId, seatIds: [seat.id], key: randomUUID() };
  const attempts = clients.length;
  const ids = await Promise.all(
    clients.map(async (c) => {
      c.cookie = original;
      const hold = await c.post<Hold>("reserve", body);
      assert(hold);
      return hold.id;
    }),
  );
  assert.equal(new Set(ids).size, 1);
  await Promise.all(clients.map((c) => c.post("checkout", { id: ids[0] })));
  const state = await audit(
    sql,
    new Map([
      [
        ids[0],
        {
          owner: clients[0].owner,
          key: body.key,
          seats: body.seatIds,
          total: seat.price,
        },
      ],
    ]),
  );
  const [ticket] = (await clients[0].post<Ticket[]>("tickets"))!;
  const scans = await Promise.all(
    clients.map(async (c, i) => {
      c.cookie = cookies[i];
      return c.post<Ticket>(
        "checkIn",
        { eventId, ticketId: ticket.id },
        "Ticket already checked in.",
      );
    }),
  );
  const admitted = scans.filter((t) => t !== null).length;
  assert(scans.every((t) => !t || (t.checkedIn && t.id === ticket.id)));
  assert.equal(admitted, 1);
  const [row] =
    await sql`select checked_in from encore.tickets where id=${ticket.id}`;
  assert.equal(row.checked_in, true);
  return {
    replays: { attempts, ...state },
    scans: { attempts, admitted, rejected: attempts - admitted },
  };
}

async function load() {
  const target = new URL(process.env.DATABASE_URL!);
  assert(
    ["localhost", "127.0.0.1"].includes(target.hostname),
    "Use local PostgreSQL",
  );
  const dbName = "encore_load_" + randomUUID().replaceAll("-", "");
  assert.equal(
    await fetch(origin, { signal: AbortSignal.timeout(1500) }).catch(
      () => null,
    ),
    null,
    "Port 3166 already occupied",
  );
  const admin = postgres(target.href, { max: 1 });
  const clients = Array.from({ length: ramp.at(-1)! }, () => new Buyer());
  const pool = 12;
  let server: ReturnType<typeof spawn> | undefined, sql: Sql | undefined;
  try {
    await admin.unsafe("create database " + dbName);
    target.pathname = "/" + dbName;
    process.env.DATABASE_URL = target.href;
    sql = postgres(target.href, { max: 1, onnotice: () => {} });
    const [pg] =
      await sql`select current_database() as database,current_setting('server_version') as server_version`;
    assert.equal(pg.database, dbName, "Expected a disposable database");
    const db = await import("../db");
    try {
      await db.migrate();
      await db.seed();
    } finally {
      await db.close();
    }
    await sql`truncate encore.tickets, encore.holds cascade`;
    server = spawn(
      process.execPath,
      [
        "node_modules/next/dist/bin/next",
        "start",
        "-H",
        "127.0.0.1",
        "-p",
        String(port),
        "--keepAliveTimeout",
        "120000",
      ],
      {
        stdio: "inherit",
        env: {
          ...process.env,
          APP_URL: origin,
          SESSION_SECRET: randomUUID(),
          DEMO_MODE: "true",
          STRIPE_SECRET_KEY: "",
          STRIPE_WEBHOOK_SECRET: "",
          ENCORE_DB_POOL: String(pool),
        },
      },
    );
    for (let i = 0; i < 80; i++) {
      assert.equal(server.exitCode, null, "Next.js failed to start");
      if ((await fetch(origin).catch(() => null))?.ok) break;
      await delay(250);
    }
    // Preconnect in small waves so the TCP listen backlog does not masquerade
    // as a database bottleneck. No buyer shares another buyer's socket.
    for (let i = 0; i < clients.length; i += 40)
      await Promise.all(
        clients.slice(i, i + 40).map(async (c) => {
          const session = await c.post<{ demo: boolean; stripe: boolean }>(
            "session",
          );
          assert(session?.demo && !session.stripe && c.cookie);
        }),
      );
    assert.equal(new Set(clients.map((c) => c.owner)).size, clients.length);
    if (smoke)
      await clients[0].post("layout", {
        eventId,
        blocks: [
          {
            id: "smoke",
            name: "Smoke",
            x: 100,
            y: 150,
            rows: 4,
            cols: 6,
            price: 80,
          },
        ],
      });
    const { seats } = (await clients[0].post<{ seats: Seat[] }>("seats", {
      eventId,
    }))!;
    assert(seats.every((s) => s.status === "available"));
    assert(seats.length <= clients.length && seats.length >= 3);
    const environment = {
      node: process.version,
      postgres: pg.server_version,
      platform: process.platform,
      arch: process.arch,
      cpu: cpus()[0].model,
      pool,
      capacity: seats.length,
      smoke,
    };
    const scenarios = [];
    for (const level of ramp)
      scenarios.push(await burst("hot", clients.slice(0, level), seats, sql));
    scenarios.push(await burst("overlap", clients, seats, sql));
    scenarios.push(await burst("sellout", clients, seats, sql));
    const extra = await collisions(
      clients.slice(0, smoke ? 10 : 100),
      seats[0],
      sql,
    );
    console.log(extra);
    if (smoke) {
      for (const [kind, orders, tickets] of [
        ["hot", 1, 1],
        ["overlap", 24, 48],
        ["sellout", 96, 96],
      ] as const) {
        const res = await fetch(origin + "/api/race", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ kind, buyers: 100 }),
        });
        assert.equal(res.status, 200);
        const frames = (await res.text())
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line));
        const results = frames.flatMap((frame) => frame.batch);
        assert.equal(
          new Set(results.map((outcome) => outcome.buyer)).size,
          100,
        );
        const proof = frames.at(-1).proof;
        assert.equal(proof.verified, true);
        assert.equal(proof.orders, orders);
        assert.equal(proof.tickets, tickets);
      }
      assert.equal(
        (await sql`select * from encore.events where id like 'lab-%'`).length,
        0,
      );
      console.log("✓ All three streamed race modes reconcile and clean up");
      await (await import("./published")).verifyPublished(origin);
    }
    return {
      generatedAt: new Date().toISOString(),
      environment,
      scenarios,
      ...extra,
    };
  } finally {
    clients.forEach((c) => c.agent.destroy());
    if (server && server.exitCode === null && server.signalCode === null) {
      const exited = once(server, "exit");
      server.kill();
      await exited;
    }
    await sql?.end();
    await admin.unsafe("drop database if exists " + dbName + " with (force)");
    await admin.end();
  }
}

// Alternate isolated processes to keep the production build, module resolution,
// connection pool and JS warmup independent between runs. Report every trial.
async function compare(baseline: string) {
  assert(!smoke && baseline, "Pass the built baseline directory to --compare");
  type Report = Awaited<ReturnType<typeof load>>;
  const trials = [];
  let first: Report | undefined;
  for (let pair = 1; pair <= 5; pair++) {
    for (const build of ["baseline", "current"]) {
      const { stdout } = await promisify(execFile)(
        process.execPath,
        ["--import", "tsx", "scripts/load.ts", "--sample"],
        {
          cwd: build === "baseline" ? baseline : process.cwd(),
          env: {
            PATH: process.env.PATH,
            NODE_ENV: "production",
            DATABASE_URL: process.env.DATABASE_URL,
            NEXT_TELEMETRY_DISABLED: "1",
          },
        },
      );
      const sample = JSON.parse(stdout.split("LOAD_REPORT ")[1]) as Report;
      if (build === "current") first ??= sample;
      const scenarios = sample.scenarios.map(
        ({
          kind,
          buyers,
          winners,
          tickets,
          duplicates,
          peakInFlight,
          p95Ms,
          elapsedMs,
        }) => ({
          kind,
          buyers,
          winners,
          tickets,
          duplicates,
          peakInFlight,
          p95Ms,
          elapsedMs,
        }),
      );
      trials.push({ pair, build, scenarios });
      console.log(
        "Pair",
        pair,
        build,
        scenarios
          .filter((s) => s.buyers === 1000)
          .map((s) => s.kind + " " + s.elapsedMs + "ms")
          .join(", "),
      );
    }
  }
  assert(first);
  return { ...first, comparison: { trials } };
}
async function main() {
  const arg = process.argv.indexOf("--compare");
  const report = arg < 0 ? await load() : await compare(process.argv[arg + 1]);
  if (process.argv.includes("--sample"))
    console.log("LOAD_REPORT " + JSON.stringify(report));
  if (record)
    await writeFile("docs/load.json", JSON.stringify(report, null, 2) + "\n");
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
