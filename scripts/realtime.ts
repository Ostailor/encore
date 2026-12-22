import { createClient } from "@supabase/supabase-js";
import { close, getSeats, reserve, release } from "../db";
import { shows } from "../lib/shows";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

async function verify() {
  const eventId = shows[0].id;
  const owner = randomUUID();
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const channel = supabase.channel("seats:" + eventId);
  let holdId: string | undefined;
  const limit = AbortSignal.timeout(45000);
  const timeout = new Promise<never>((_, reject) =>
    limit.addEventListener("abort", () =>
      reject(Error("Realtime verification timed out")),
    ),
  );
  try {
    const received = new Promise<string[]>((resolve) => {
      channel.on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "seat_updates",
          filter: "event_id=eq." + eventId,
        },
        (payload) => resolve(Object.keys(payload.new).sort()),
      );
    });
    await Promise.race([
      timeout,
      new Promise<void>((resolve, reject) =>
        channel.subscribe((status, error) => {
          if (status === "SUBSCRIBED") resolve();
          if (error) reject(error);
        }),
      ),
    ]);
    const seat = (await getSeats(eventId, owner)).seats.find(
      (s) => s.status === "available",
    )!;
    // A cold local Realtime instance may still be initializing its replication slot
    // after the socket joins. Generate a fresh change if the first signal is missed.
    let fields: string[] | undefined;
    for (let attempt = 0; attempt < 4 && !fields; attempt++) {
      holdId = (await reserve(eventId, owner, [seat.id], randomUUID())).id;
      fields = await Promise.race([
        timeout,
        received,
        new Promise<undefined>((resolve) =>
          setTimeout(() => resolve(undefined), 5000),
        ),
      ]);
      if (!fields) {
        await release(holdId, owner);
        holdId = undefined;
      }
    }
    assert.ok(fields, "No Realtime events received");

    assert.deepEqual(fields, ["changed", "event_id"]);
    assert.equal(
      (await getSeats(eventId, randomUUID())).seats.find(
        (s) => s.id === seat.id,
      )?.status,
      "held",
    );
    console.log(
      "✓ Realtime delivered an inventory change with only event_id and changed. Second buyer sees held seat.",
    );
  } finally {
    if (holdId) await release(holdId, owner);
    await supabase.removeChannel(channel);
    await close();
  }
}
verify().then(
  () => process.exit(0),
  (e) => {
    console.error(e.message);
    process.exit(1);
  },
);
