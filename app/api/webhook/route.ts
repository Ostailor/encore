import { stripe, processEvent } from "@/lib/payment";
export async function POST(req: Request) {
  let event;
  try {
    event = stripe().webhooks.constructEvent(
      await req.text(),
      req.headers.get("stripe-signature") || "",
      process.env.STRIPE_WEBHOOK_SECRET!,
    );
  } catch {
    return new Response("Invalid signature", { status: 400 });
  }
  try {
    await processEvent(event);
    return Response.json({ received: true });
  } catch {
    return new Response("Fulfillment failed", { status: 500 });
  }
}
