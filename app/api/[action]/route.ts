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
  const { userId, admin, save } = await identity();
  const suffix = suffixFor(userId);
  const { action } = await params;
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return fail("Invalid request.");
  const { eventId, seatIds, id, key, ticketId, password, blocks } = body;
  const show = shows.find((s) => s.id === eventId);
  const uuid = (s: unknown) =>
    typeof s === "string" &&
    /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(s);
  const ok = Response.json;
  try {
    switch (action) {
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
      case "listings":
        return ok(await listings(userId, suffix));
      case "prices":
        return ok(await db.startingPrices());
      case "tickets":
        return ok(
          (await db.tickets(userId)).map((ticket) => ({
            ...ticket,
            eventId: visibleId(ticket.eventId),
          })),
        );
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
        if (action === "seats") {
          const snapshot = await db.getSeats(
            await venueId(show.id, suffix),
            userId,
          );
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
          ...(await db.reserve(
            await venueId(show.id, suffix, true),
            userId,
            seatIds,
            key,
          )),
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
        if (action === "stats")
          return ok(await db.stats(await venueIds(suffix)));
        if (!show) return fail("Select an event.");
        if (action === "sectionStats")
          return ok(await sectionStats(await venueId(show.id, suffix)));
        if (action === "checkIn") {
          if (!uuid(ticketId)) return fail("Invalid ticket code.");
          return ok({
            ...(await db.checkIn(ticketId, show.id + suffix)),
            eventId: show.id,
          });
        }
        if (
          !Array.isArray(blocks) ||
          blocks.some((b) => !b || typeof b !== "object")
        )
          return fail("Invalid layout.");
        await db.saveLayout(await venueId(show.id, suffix, true), blocks);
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
