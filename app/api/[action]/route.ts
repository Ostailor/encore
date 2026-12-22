import {
  activity,
  catalog,
  customId,
  guests,
  program,
  publish,
} from "@/db/programs";
import {
  showcase,
  venueId,
  venueIds,
  suffixFor,
  visibleId,
  visit,
  admitRun,
} from "@/db/showcase";
import { runRace, sectionStats, listings } from "@/db/runs";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import * as db from "@/db";
import { admitted, queue, limitLogin, leaveQueue } from "@/lib/queue";
import { checkout } from "@/lib/payment";
import { shows } from "@/lib/shows";

const fail = (error: string, status = 400) =>
  Response.json({ error }, { status });
const sign = (text: string) =>
  createHmac("sha256", process.env.SESSION_SECRET!).update(text).digest("hex");
const equal = (a: string, b: string) =>
  timingSafeEqual(Buffer.from(sign(a)), Buffer.from(sign(b)));
async function identity() {
  const jar = await cookies();
  const [id, role, signature] = (jar.get("encore")?.value || "").split(".");
  const valid = id && signature && equal(signature, sign(id + "." + role));
  const userId = valid ? id : randomUUID();
  const admin =
    showcase || (valid && role === "staff") || process.env.DEMO_MODE === "true";
  function save(staff: boolean) {
    const data = userId + "." + (staff ? "staff" : "guest");
    jar.set("encore", data + "." + sign(data), {
      httpOnly: true,
      path: "/",
      secure: showcase || process.env.APP_URL?.startsWith("https:"),
      sameSite: "lax",
      maxAge: 60 * 60 * 24 * 30,
    });
  }
  if (!valid) save(false);
  return { userId, admin, save };
}
export async function POST(
  req: Request,
  { params }: { params: Promise<{ action: string }> },
) {
  if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32)
    return fail("Set a strong SESSION_SECRET in .env.local.", 503);
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== req.headers.get("host"))
    return fail("Origin rejected", 403);
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    return fail("Expected JSON.");
  const { userId: viewer, admin, save } = await identity();
  const demo = showcase || process.env.DEMO_MODE === "true";
  const companion = req.headers.get("x-encore-guest");
  // A companion tab gets its own buyer identity. A client cannot supply an
  // existing owner ID or impersonate someone with a different signed cookie.
  const userId =
    demo && companion && /^[a-f0-9-]{36}$/.test(companion)
      ? sign("companion:" + viewer + ":" + companion)
      : viewer;
  const suffix = suffixFor(userId);
  const { action } = await params;
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return fail("Invalid request.");
  const { eventId, seatIds, id, key, ticketId, password, blocks } = body;

  const uuid = (s: unknown) =>
    typeof s === "string" &&
    /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(s);
  const ok = Response.json;
  try {
    const custom =
      demo && customId(eventId) && !["listings", "catalog"].includes(action)
        ? await program(eventId, userId)
        : undefined;
    const show = custom ?? shows.find((s) => s.id === eventId);
    const venue = (write = false) =>
      custom?.channel ?? venueId(show!.id, suffix, write);
    switch (action) {
      case "publish":
        if (!demo || userId !== viewer)
          return fail("Create an event from the organizer window.", 403);
        return ok(await publish(userId, body));
      case "catalog":
        return ok(demo ? await catalog(userId, body.invites ?? eventId) : []);
      case "cancelTicket":
        if (!custom?.channel || !uuid(ticketId))
          return fail("A published event and valid ticket are required.");
        await db.cancelTicket(ticketId, custom.channel, userId);
        return ok(null);
      case "activity":
        if (!custom?.owned)
          return fail("Only the host can view this event's activity.", 403);
        return ok(await activity(custom.channel!, userId));
      case "guests":
        if (!custom?.owned)
          return fail("Only the host can view this guest list.", 403);
        return ok(await guests(custom.channel!, userId));
      case "session":
        if (showcase) await db.connection`select 1 from encore.events limit 1`;
        return ok({
          stripe: !showcase && !!process.env.STRIPE_SECRET_KEY,
          suffix,
          admin,
          demo: showcase || process.env.DEMO_MODE === "true",
        });
      case "login":
        if (showcase) return fail("Not available in the demo.", 403);
        if (!(await limitLogin())) return fail("Try again in one minute.", 429);
        if (
          !process.env.ORGANIZER_PASSWORD ||
          typeof password !== "string" ||
          !equal(password, process.env.ORGANIZER_PASSWORD)
        )
          return fail("Invalid organizer password.", 403);
        save(true);
        return ok(null);
      case "logout":
        save(false);
        return ok(null);
      case "listings": {
        const extra = demo
          ? await catalog(userId, body.invites ?? eventId)
          : [];
        return ok(
          await listings(
            userId,
            suffix,
            new Map(extra.map((s) => [s.channel!, s.id])),
          ),
        );
      }
      case "prices":
        return ok(await db.startingPrices());
      case "tickets": {
        const tickets = await db.tickets(userId);
        const shared = tickets.some((t) => t.eventId.startsWith("venue-"))
          ? await catalog(userId)
          : [];
        return ok(
          tickets.flatMap((ticket) => {
            const info = shared.find((s) => s.channel === ticket.eventId);
            if (!info && ticket.eventId.startsWith("venue-")) return [];
            return {
              ...ticket,
              eventId: info?.id ?? visibleId(ticket.eventId),
              show: info,
            };
          }),
        );
      }
      case "race":
        if (showcase) {
          if (
            !["hot", "overlap", "sellout"].includes(body.kind) ||
            ![100, 500, 1000].includes(body.buyers)
          )
            return fail("Invalid race.");
          if (!(await admitRun(userId)))
            return fail("Live capacity reached. Please try again later.", 429);
          return runRace(body.kind, body.buyers);
        }
        if (
          !admin ||
          process.env.DEMO_MODE !== "true" ||
          !["localhost", "127.0.0.1", "[::1]"].includes(
            new URL(req.url).hostname,
          )
        )
          return fail("Live runs are available in the local demo only.", 403);
        return runRace(body.kind, body.buyers);
      case "leave":
        if (!show?.demand) return fail("Invalid queue.");
        if (showcase) await visit(show.id, userId, "leave");
        else await leaveQueue(show.id, userId);
        return ok(null);
      case "queue":
        if (!show?.demand) return fail("Invalid queue.");
        return ok(
          showcase
            ? await visit(show.id, userId, "queue")
            : await queue(show.id, userId),
        );
      case "seats":
      case "reserve":
        if (!show) return fail("Unknown event.");
        if (
          show.demand &&
          !(showcase
            ? (await visit(show.id, userId, "check")).admitted
            : await admitted(show.id, userId))
        )
          return fail("Please rejoin the waiting room.", 403);
        if (
          custom &&
          action === "reserve" &&
          Date.parse(custom.date) <= Date.now()
        )
          return fail("Ticket sales have ended.", 409);
        if (action === "seats") {
          const snapshot = await db.getSeats(await venue(), userId);
          if (snapshot.hold) snapshot.hold.eventId = show.id;
          return ok({ ...snapshot, serverNow: Date.now() });
        }
        if (
          !Array.isArray(seatIds) ||
          !seatIds.length ||
          seatIds.length > 6 ||
          !seatIds.every((s) => typeof s === "string" && s.length < 128) ||
          !uuid(key)
        )
          return fail("Choose up to six seats.");
        return ok({
          ...(await db.reserve(await venue(true), userId, seatIds, key)),
          eventId: show.id,
        });
      case "checkout":
      case "release":
        if (!uuid(id)) return fail("Invalid hold.");
        if (action === "checkout" && showcase) {
          await db.fulfill(id, userId);
          return ok({});
        }
        if (action === "checkout") return ok(await checkout(id, userId));
        await db.release(id, userId);
        return ok(null);
      case "sectionStats":
      case "stats":
      case "checkIn":
      case "layout":
        if (!admin) return fail("Organizer access required", 403);
        if (action === "stats") {
          const owned = demo ? await catalog(userId, undefined, true) : [];
          return ok(
            await db.stats(
              [...(await venueIds(suffix)), ...owned.map((s) => s.channel!)],
              [...shows, ...owned],
            ),
          );
        }
        if (custom && !custom.owned)
          return fail("Only the host can manage this event.", 403);
        if (!show) return fail("Select an event.");
        if (action === "sectionStats")
          return ok(await sectionStats(await venue()));
        if (action === "checkIn") {
          if (!uuid(ticketId)) return fail("Invalid ticket code.");
          return ok({
            ...(await db.checkIn(
              ticketId,
              custom?.channel ?? show.id + suffix,
            )),
            eventId: show.id,
          });
        }
        if (
          !Array.isArray(blocks) ||
          blocks.some((b) => !b || typeof b !== "object")
        )
          return fail("Invalid layout.");
        if (
          custom &&
          (blocks.some((b) => b.price > 500) ||
            blocks.reduce((sum, b) => sum + b.cols * b.rows, 0) > 300)
        )
          return fail("Keep the layout within 300 seats and $500 per seat.");
        await db.saveLayout(await venue(true), blocks);
        return ok(null);
      default:
        return fail("Not found.", 404);
    }
  } catch (e) {
    if (e instanceof db.InventoryError) return fail(e.message, 409);
    console.error(
      "Encore request failed",
      action,
      e instanceof Error ? e.name : "Error",
    );
    return fail("Service unavailable. Please try again.", 503);
  }
}
