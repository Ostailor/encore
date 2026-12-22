// Offline portfolio fallback. Only visitor changes go into storage. Reconstruct
// the sample sales from the original layout so price edits preserve revenue.
import { expand, layout, validatedLayout } from "../db/layout";
import { shows } from "./shows";
import type { Block, Hold, Listing, Seat, Show, Stats, Ticket } from "./types";

type State = {
  blocks: Record<string, Block[]>;
  holds: (Hold & { key: string })[];
  tickets: Ticket[];
  queues: Record<string, number>;
};
type Params = Partial<{
  eventId: string;
  seatIds: string[];
  blocks: Block[];
  key: string;
  id: string;
  ticketId: string;
}>;
const storageKey = "encore.sandbox.v1";
let volatile: string | undefined;

const samples = new Map(
  shows.map(({ id, price }, index) => [
    id,
    expand(layout(price))
      .filter(
        (_, i) =>
          i > 1 && (i * 137 + index * 17) % 293 < 65 + ((index * 53) % 117),
      )
      .map((seat, i) => ({ seat, checkedIn: i % 7 < 1 + (index % 5) })),
  ]),
);

function inventory(state: State, show: Show) {
  const eventId = show.id;
  const blocks = state.blocks[eventId] ?? layout(show.price);
  const sales: Pick<Ticket, "seat" | "checkedIn">[] = [
    ...samples.get(eventId)!,
    ...state.tickets.filter((t) => t.eventId === eventId),
  ];
  const sold = new Set(sales.map((t) => t.seat.id));
  const hold = state.holds.find((h) => h.eventId === eventId) ?? null;
  const seats = expand(blocks);
  for (const seat of seats) {
    if (sold.has(seat.id)) seat.status = "sold";
    else if (hold?.seats.includes(seat.id)) seat.status = "mine";
  }
  function totals(section?: string) {
    const orders = section
      ? sales.filter((t) => t.seat.section === section)
      : sales;
    return {
      sold: orders.length,
      checkedIn: orders.filter((t) => t.checkedIn).length,
      revenue: orders.reduce((sum, t) => sum + t.seat.price, 0),
      held: seats.filter(
        (t) => t.status === "mine" && (!section || t.section === section),
      ).length,
    };
  }
  return { blocks, seats, hold, sales, totals };
}

function listing(seats: Seat[], hold: Hold | null): Listing {
  const available = seats.filter((s) => s.status === "available");
  const tiers = [...new Set(seats.map((s) => s.price))]
    .sort((a, b) => a - b)
    .map((price) => ({
      price,
      available: available.filter((s) => s.price === price).length,
    }));
  return {
    capacity: seats.length,
    available: available.length,
    tiers,
    price: (tiers.find((t) => t.available) || tiers[0]).price,
    expiresAt: hold?.expiresAt,
  };
}

function dispatch(
  state: State,
  action: string,
  p: Params,
  now: number,
): unknown {
  state.holds = state.holds.filter((h) => Date.parse(h.expiresAt) > now);
  switch (action) {
    case "session":
      return { demo: true, admin: true, stripe: false };
    case "login":
    case "logout":
      return null;
    case "tickets":
      return state.tickets;
    case "stats":
      return shows.map((show): Stats => {
        const { blocks, seats, totals } = inventory(state, show);
        return {
          eventId: show.id,
          blocks,
          capacity: seats.length,
          ...totals(),
        };
      });
    case "prices":
    case "listings":
      return Object.fromEntries(
        shows.map((show) => {
          const { seats, hold } = inventory(state, show);
          const info = listing(seats, hold);
          return [show.id, action === "prices" ? info.price : info];
        }),
      );
    case "release":
      state.holds = state.holds.filter((h) => h.id !== p.id);
      return null;
    case "checkout":
      if (p.id && state.tickets.some((t) => t.holdId === p.id)) return {};
  }
  const eventId =
    action === "checkout"
      ? state.holds.find((h) => h.id === p.id)?.eventId
      : p.eventId;
  const show = shows.find((s) => s.id === eventId);
  if (!show)
    throw Error(
      action === "checkout" ? "Reservation expired." : "Unknown event.",
    );
  const { id } = show;
  const { blocks, seats, hold, sales, totals } = inventory(state, show);
  const admission = state.queues[id];
  const admitted = !!hold || (now >= admission && now < admission + 720_000);
  if (show.demand && !admitted && (action === "reserve" || action === "seats"))
    throw Error("Please rejoin the waiting room.");
  switch (action) {
    case "queue":
      if (admitted) state.queues[id] = now;
      else if (!admission || now >= admission + 720_000)
        state.queues[id] = now + 1500;
      return { admitted, position: admitted ? 0 : 1 };
    case "leave":
      delete state.queues[id];
      return null;
    case "seats":
      return { seats, hold, serverNow: now };
    case "reserve": {
      const ids = [...(p.seatIds ?? [])].sort();
      if (
        !p.key ||
        !ids.length ||
        ids.length > 6 ||
        new Set(ids).size !== ids.length
      )
        throw Error("Choose 1 to 6 distinct seats.");
      if (hold) {
        if (
          hold.key === p.key &&
          JSON.stringify(hold.seats) === JSON.stringify(ids)
        )
          return hold;
        throw Error("Release your current reservation first.");
      }
      const chosen = seats.filter(
        (s) => s.status === "available" && ids.includes(s.id),
      );
      if (chosen.length !== ids.length)
        throw Error("Seat unavailable. Please choose again.");
      const next = {
        id: crypto.randomUUID(),
        eventId: id,
        key: p.key,
        seats: ids,
        total: chosen.reduce((sum, seat) => sum + seat.price, 0),
        expiresAt: new Date(now + 300_000).toISOString(),
      };
      state.holds.push(next);
      return next;
    }
    case "checkout": {
      if (!hold || hold.id !== p.id) throw Error("Reservation expired.");
      const issued = seats
        .filter((s) => s.status === "mine")
        .map((seat): Ticket => ({
          id: crypto.randomUUID(),
          eventId: id,
          holdId: hold.id,
          seat: { ...seat, status: "sold" },
          purchasedAt: new Date(now).toISOString(),
          checkedIn: false,
        }));
      if (issued.length !== hold.seats.length)
        throw Error("Seat unavailable. Please choose again.");
      state.tickets.unshift(...issued);
      state.holds = state.holds.filter((h) => h !== hold);
      return {};
    }
    case "checkIn": {
      const ticket = state.tickets.find(
        (t) => t.id === p.ticketId && t.eventId === id,
      );
      if (!ticket) throw Error("Invalid ticket for this event.");
      if (ticket.checkedIn) throw Error("Ticket already checked in.");
      ticket.checkedIn = true;
      return ticket;
    }
    case "sectionStats":
      return blocks.map((b) => ({ section: b.name, ...totals(b.name) }));
    case "layout": {
      if (hold)
        throw Error(
          "Please wait until active reservations expire or complete.",
        );
      const next = validatedLayout(p.blocks ?? []);
      const proposed = new Map(expand(next).map((s) => [s.id, s.section]));
      if (sales.some(({ seat }) => proposed.get(seat.id) !== seat.section))
        throw Error("You cannot remove sold seats or rename their sections.");
      state.blocks[id] = next;
      return null;
    }
    default:
      throw Error("Unknown action.");
  }
}

export async function sandbox<T>(
  action: string,
  params: object = {},
): Promise<T> {
  // Re-read inside the lock. A failed action never commits a partial cart.
  function transaction(): T {
    let raw = volatile;
    try {
      raw ??= localStorage.getItem(storageKey) ?? undefined;
    } catch {
      /* Private browsing. */
    }
    const state: State = raw
      ? JSON.parse(raw)
      : { blocks: {}, tickets: [], holds: [], queues: {} };
    const result = dispatch(state, action, params, Date.now());
    const next = JSON.stringify(state);
    if (next !== raw) {
      try {
        localStorage.setItem(storageKey, next);
        volatile = undefined;
      } catch {
        volatile = next;
      }
    }
    return result as T;
  }
  if (typeof navigator !== "undefined" && navigator.locks)
    return navigator.locks.request(storageKey, transaction);
  return transaction();
}
