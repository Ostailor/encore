// Run inside the load harness's disposable local production server.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { shows } from "../lib/shows";
import type {
  Guest,
  Hold,
  Listing,
  Seat,
  Show,
  Stats,
  Ticket,
} from "../lib/types";

async function visitor(base: string, cookie = "", companion?: string) {
  async function post(action: string, body: object = {}) {
    const res = await fetch(base + "/api/" + action, {
      method: "POST",
      headers: {
        cookie,
        origin: base,
        "Content-Type": "application/json",
        ...(companion ? { "x-encore-guest": companion } : {}),
      },
      body: JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    cookie = res.headers.get("set-cookie")?.split(";")[0] || cookie;
    return { status: res.status, data: await res.json() };
  }
  async function request<T = unknown>(
    action: string,
    body: object = {},
    expected = 200,
  ) {
    const { status, data } = await post(action, body);
    assert.equal(
      status,
      expected,
      `${action} returned ${status}: ${data?.error ?? "unexpected response"}`,
    );
    return data as T;
  }
  const session = await request<{ demo: boolean; stripe: boolean }>("session");
  assert(
    session.demo && !session.stripe && cookie,
    "Expected a signed demo session",
  );
  return { cookie, request, post };
}

export async function verifyPublished(base: string) {
  assert(["localhost", "127.0.0.1"].includes(new URL(base).hostname));
  const [host, first, second, outsider] = await Promise.all(
    Array.from({ length: 4 }, () => visitor(base)),
  );
  assert.equal(
    new Set([host, first, second, outsider].map((v) => v.cookie)).size,
    4,
  );

  const day = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
  const block = {
    id: "floor",
    name: "Floor",
    rows: 2,
    cols: 4,
    x: 345,
    y: 190,
    price: 45,
  };
  const event = {
    title: "After Dark",
    subtitle: "A live session",
    venue: "Test Hall",
    city: "Brooklyn",
    date: day + "T19:30",
    category: shows[0].category,
    image: shows[0].image,
    blocks: [block],
    key: randomUUID(),
  };
  for (const invalid of [
    { date: "2001-01-01T19:30" },
    { blocks: [{ ...block, price: 501 }] },
  ]) {
    const res = await host.post("publish", {
      ...event,
      ...invalid,
      key: randomUUID(),
    });
    assert(
      [400, 409].includes(res.status) && res.data.error,
      "Invalid publication was accepted",
    );
  }
  const show = await host.request<Show>("publish", event);
  assert.match(show.id, /^show-[a-f0-9-]{36}$/i);
  assert.equal(show.published, true);
  assert.equal(show.title, event.title);
  assert.equal(show.price, block.price);
  assert.equal(
    new Date(show.date).toLocaleTimeString("en-GB", {
      timeZone: "America/New_York",
      hour: "2-digit",
      minute: "2-digit",
    }),
    "19:30",
  );
  assert.equal((await host.request<Show>("publish", event)).id, show.id);
  await host.request("publish", { ...event, title: "Different show" }, 409);
  const eventId = show.id;
  const link = { eventId };
  const ids = async (v: typeof host, query: object = {}) =>
    (await v.request<Show[]>("catalog", query)).map((s) => s.id);
  assert.deepEqual(await ids(host), [eventId]);
  assert.deepEqual(await ids(outsider), []);
  assert.equal(
    (await outsider.request<Record<string, Listing>>("listings"))[eventId],
    undefined,
  );
  assert.equal(
    (await outsider.request<Stats[]>("stats")).some(
      (r) => r.eventId === eventId,
    ),
    false,
  );
  for (const buyer of [first, second]) {
    assert.deepEqual(await ids(buyer, link), [eventId]);
    const listing = (
      await buyer.request<Record<string, Listing>>("listings", link)
    )[eventId];
    assert.equal(listing.available, 8);
  }
  await first.request("guests", link, 403);
  await first.request("sectionStats", link, 403);
  await first.request(
    "layout",
    { ...link, blocks: [{ ...block, price: 1 }] },
    403,
  );

  // Both buyers see the same seat as available before either reserves it.
  const map = (v: typeof host) =>
    v.request<{ seats: Seat[]; hold: Hold | null }>("seats", link);
  const [a, b] = await Promise.all([map(first), map(second)]);
  assert.deepEqual(a.seats, b.seats);
  assert.equal(a.seats.length, 8);
  assert(a.seats.every((s) => s.status === "available"));
  const seatId = a.seats[0].id;
  const attempts = await Promise.all(
    [first, second].map(async (buyer) => ({
      buyer,
      ...(await buyer.post("reserve", {
        eventId,
        seatIds: [seatId],
        key: randomUUID(),
      })),
    })),
  );
  const winner = attempts.find((r) => r.status === 200);
  const loser = attempts.find((r) => r.status === 409);
  assert(winner && loser, "Expected one successful hold and one seat conflict");
  assert.match(loser.data.error, /seat unavailable/i);
  const hold: Hold = winner.data;
  assert.deepEqual(hold.seats, [seatId]);
  assert.equal(hold.total, block.price);
  assert.equal((await map(loser.buyer)).seats[0].status, "held");
  assert.deepEqual(await ids(winner.buyer), [eventId]);
  await loser.buyer.request("checkout", { id: hold.id }, 409);
  const stats = async () =>
    (await host.request<Stats[]>("stats")).find((r) => r.eventId === eventId)!;
  assert.equal((await stats()).held, 1);

  await winner.buyer.request("checkout", { id: hold.id });
  await winner.buyer.request("checkout", { id: hold.id });
  assert.deepEqual(await ids(winner.buyer), [eventId]);
  assert.equal((await map(loser.buyer)).seats[0].status, "sold");
  assert.deepEqual(await loser.buyer.request("tickets"), []);
  assert.deepEqual(await host.request("tickets"), []);
  const wallet = () => winner.buyer.request<Ticket[]>("tickets");
  const issued = await wallet();
  assert.equal(issued.length, 1);
  const ticket = issued[0];
  assert.equal(ticket.eventId, eventId);
  assert.equal(ticket.seat.id, seatId);
  const guests = () => host.request<Guest[]>("guests", link);
  const list = await guests();
  assert.equal(list.length, 1);
  assert.equal(list[0].id, ticket.id);
  assert.equal(list[0].seat.id, seatId);
  assert(list[0].order && !list[0].checkedIn);
  const scan = { eventId, ticketId: ticket.id };
  await winner.buyer.request("checkIn", scan, 403);
  const scans = await Promise.all([
    host.post("checkIn", scan),
    host.post("checkIn", scan),
  ]);
  assert.deepEqual(scans.map((r) => r.status).sort(), [200, 409]);
  assert.equal((await wallet())[0].checkedIn, true);
  assert.equal((await guests())[0].checkedIn, true);
  const totals = await stats();
  assert.deepEqual(
    [totals.sold, totals.held, totals.checkedIn, totals.revenue],
    [1, 0, 1, block.price],
  );
  assert.deepEqual(await ids(outsider), []);
  console.log(
    "✓ Unlisted publishing, shared inventory, buyer conflict, guest access and admission totals",
  );

  await winner.buyer.request("cancelTicket", scan, 409);
  // A second tab inherits the host's signed cookie, but must act as a buyer.
  const tab = randomUUID();
  const companion = await visitor(base, host.cookie, tab);
  assert(
    companion.cookie === host.cookie,
    "Companion changed the signed cookie",
  );
  assert.deepEqual(await ids(companion), []);
  assert.deepEqual(await ids(companion, link), [eventId]);
  await companion.request("guests", link, 403);
  await companion.request("publish", event, 403);
  await companion.request("checkIn", scan, 403);
  const returnSeat = a.seats[1].id;
  async function buy(v: typeof host) {
    const order = await v.request<Hold>("reserve", {
      eventId,
      seatIds: [returnSeat],
      key: randomUUID(),
    });
    await v.request("checkout", { id: order.id });
    const passes = await v.request<Ticket[]>("tickets");
    assert.equal(passes.length, 1);
    assert.equal(passes[0].seat.id, returnSeat);
    assert.equal(passes[0].holdId, order.id);
    return { id: order.id, ticketId: passes[0].id };
  }
  const original = await buy(companion);
  assert.deepEqual(await host.request("tickets"), []);
  // Copying only the tab ID into another browser cannot recover a ticket.
  const foreignTab = await visitor(base, outsider.cookie, tab);
  assert.deepEqual(await foreignTab.request("tickets"), []);
  const cancel = { eventId, ticketId: original.ticketId };
  await foreignTab.request("cancelTicket", cancel, 409);
  await host.request("cancelTicket", cancel, 409);
  assert.equal((await guests()).length, 2);
  assert.equal(await companion.request("cancelTicket", cancel), null);
  assert.equal(await companion.request("cancelTicket", cancel), null);
  const replay = await companion.post("checkout", { id: original.id });
  assert(
    [200, 409].includes(replay.status),
    "Unexpected response to a canceled order replay",
  );
  assert.deepEqual(await companion.request("tickets"), []);
  assert.equal((await map(loser.buyer)).seats[1].status, "available");
  assert.equal((await stats()).revenue, block.price);
  assert.equal((await guests()).length, 1);
  await host.request("checkIn", cancel, 409);

  const replacement = await buy(loser.buyer);
  assert.notEqual(replacement.ticketId, original.ticketId);
  await host.request("checkIn", cancel, 409);
  // A late retry for the old ticket cannot return the new owner's seat.
  await companion.request("cancelTicket", cancel);
  assert.equal((await map(host)).seats[1].status, "sold");
  const claim = { eventId, ticketId: replacement.ticketId };
  const [admit, refund] = await Promise.all([
    host.post("checkIn", claim),
    loser.buyer.post("cancelTicket", claim),
  ]);
  assert.deepEqual([admit.status, refund.status].sort(), [200, 409]);
  const scanned = admit.status === 200;
  const sold = scanned ? 2 : 1;
  const final = await stats();
  assert.deepEqual(
    [final.sold, final.held, final.checkedIn, final.revenue],
    [sold, 0, sold, sold * block.price],
  );
  await companion.request("activity", link, 403);
  const history = await host.request<
    { order: string; kind: string; amount: number; seats: string[] }[]
  >("activity", link);
  assert.deepEqual(
    history.filter((t) => t.order === original.id).map((t) => t.kind),
    ["cancelled", "sold", "held"],
  );
  assert.deepEqual(
    history.filter((t) => t.order === replacement.id).map((t) => t.kind),
    [scanned ? "checked_in" : "cancelled", "sold", "held"],
  );
  assert.equal(
    history.reduce(
      (v, t) =>
        v +
        (t.kind === "sold" ? t.amount : t.kind === "cancelled" ? -t.amount : 0),
      0,
    ),
    final.revenue,
  );
  assert(history.every((t) => t.seats.length === 1));
  const remaining = await guests();
  assert.equal(remaining.length, sold);
  assert(remaining.every((g) => g.checkedIn));
  assert.equal(
    (await map(host)).seats[1].status,
    scanned ? "sold" : "available",
  );
  console.log(
    "✓ Companion isolation, idempotent returns, resale and check-in vs. cancellation",
  );
}
