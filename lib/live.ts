import { useEffect, useRef } from "react";
import { createClient } from "@supabase/supabase-js";
import { session } from "./api";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL,
  key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const client =
  typeof window !== "undefined" && url && key
    ? createClient(url, key, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
    : null;
const channels = new Map<string, string>();
export function rememberChannel(show: { id: string; channel?: string }) {
  if (show.channel) channels.set(show.id, show.channel);
}
let subscription = 0;
export function useLive(eventId: string, refresh: () => void, poll = true) {
  const callback = useRef(refresh);
  useEffect(() => {
    callback.current = refresh;
  }, [refresh]);
  useEffect(() => {
    if (!eventId) return;
    const sync = () => {
      if (!document.hidden) callback.current();
    };
    let disposed = false,
      unsubscribe: (() => void) | undefined;
    if (client)
      void session()
        .then(({ suffix, offline }) => {
          if (disposed || offline) return;
          const id = channels.get(eventId) ?? eventId + (suffix || "");
          const channel = client
            .channel("seats:" + id + ":" + ++subscription)
            .on(
              "postgres_changes",
              {
                event: "*",
                schema: "public",
                table: "seat_updates",
                filter: "event_id=eq." + id,
              },
              sync,
            )
            .subscribe();
          unsubscribe = () => {
            void client.removeChannel(channel);
          };
        })
        .catch(() => {});
    const timer = poll
      ? setInterval(
          sync,
          client ? (eventId.startsWith("show-") ? 4000 : 8000) : 1500,
        )
      : undefined;
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      disposed = true;
      unsubscribe?.();
      clearInterval(timer);
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [eventId, poll]);
}
