import { useEffect, useRef } from "react";
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL,
  key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const client =
  url && key
    ? createClient(url, key, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
    : null;

export function useLive(eventId: string, refresh: () => void) {
  const callback = useRef(refresh);
  useEffect(() => {
    callback.current = refresh;
  }, [refresh]);
  useEffect(() => {
    if (!eventId) return;
    const sync = () => callback.current();
    const channel = client
      ?.channel("seats:" + eventId)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "seat_updates",
          filter: "event_id=eq." + eventId,
        },
        sync,
      )
      .subscribe();
    // Polling also observes time-based expiration, which produces no database write.
    const timer = setInterval(sync, client ? 5000 : 1500);
    window.addEventListener("focus", sync);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", sync);
      if (channel) void client?.removeChannel(channel);
    };
  }, [eventId]);
}
