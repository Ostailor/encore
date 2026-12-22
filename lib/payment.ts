import Stripe from "stripe";
import { createHash } from "node:crypto";
import { fulfill, getHold } from "@/db";
import { shows } from "./shows";

export function stripe() {
  const key = process.env.STRIPE_SECRET_KEY;
  if (
    !key ||
    !/^(sk|rk|rkcs)_test_/.test(key) ||
    !process.env.STRIPE_WEBHOOK_SECRET
  )
    throw Error("Configure Stripe sandbox and webhook credentials.");
  return new Stripe(key);
}
export async function checkout(id: string, userId: string) {
  if (!process.env.STRIPE_SECRET_KEY && process.env.DEMO_MODE === "true") {
    await fulfill(id, userId);
    return {};
  }
  const hold = await getHold(id, userId);
  if (process.env.DEMO_MODE === "true" && hold.eventId.startsWith("venue-")) {
    await fulfill(id, userId);
    return {};
  }
  const show = shows.find((s) => s.id === hold.eventId)!;
  const base = new URL(process.env.APP_URL!).origin;
  const suffix = Array.from(
    createHash("sha256").update(id).digest().subarray(0, 8),
    (n) => String.fromCharCode(97 + (n % 26)),
  ).join("");
  const session = await stripe().checkout.sessions.create(
    {
      integration_identifier: "encore_" + suffix,
      success_url: base + "/?paid=" + id,
      cancel_url: base + "/?show=" + show.id,
      mode: "payment",
      metadata: { hold: id, owner: userId, app: "encore" },
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: "usd",
            unit_amount: hold.total * 100,
            product_data: {
              name: show.title,
              description: hold.seats.length + " ticket(s) · " + show.venue,
            },
          },
        },
      ],
      custom_text: {
        submit: {
          message:
            "Complete payment by " +
            new Date(hold.expiresAt).toUTCString() +
            ". Payments received after release will be refunded.",
        },
      },
    },
    { idempotencyKey: "encore-" + id },
  );
  return { url: session.url };
}
export async function processEvent(event: Stripe.Event) {
  if (event.livemode) throw Error("Live event rejected");
  if (
    ![
      "checkout.session.completed",
      "checkout.session.async_payment_succeeded",
      "checkout.session.async_payment_failed",
    ].includes(event.type)
  )
    return;
  const session = event.data.object as Stripe.Checkout.Session;
  if (session.metadata?.app !== "encore") return;
  const { hold, owner } = session.metadata;
  if (event.type === "checkout.session.async_payment_failed") {
    // Only this reservation may be released. An expired one has already returned to inventory.
    const { release } = await import("@/db");
    try {
      await release(hold, owner);
    } catch (err) {
      if (!(err instanceof Error && err.message === "Reservation expired."))
        throw err;
    }
    return;
  }
  if (session.payment_status !== "paid") return;
  try {
    if (session.currency !== "usd" || session.amount_total === null)
      throw Error("Invalid amount");
    await fulfill(hold, owner, session.amount_total);
  } catch (err) {
    if (!(err instanceof Error && err.message === "Reservation expired."))
      throw err;
    if (typeof session.payment_intent !== "string")
      throw Error("Missing payment intent");
    await stripe().refunds.create(
      { payment_intent: session.payment_intent },
      { idempotencyKey: "expired-" + hold },
    );
  }
}
