const hosted = process.env.NEXT_PUBLIC_SHOWCASE === "true";

let isolated: string | undefined;
export function guestTab() {
  if (typeof window === "undefined") return "";
  if (isolated !== undefined) return isolated;
  const guest = new URLSearchParams(location.search).get("guest") === "1";
  try {
    if (guest && !sessionStorage.getItem("encore-guest"))
      sessionStorage.setItem("encore-guest", crypto.randomUUID());
    isolated = sessionStorage.getItem("encore-guest") || "";
  } catch {
    isolated = guest ? crypto.randomUUID() : "";
  }
  return isolated;
}
async function send<T>(
  action: string,
  params: object,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch("/api/" + action, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(guestTab() ? { "x-encore-guest": guestTab() } : {}),
    },
    body: JSON.stringify(params),
    signal,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok)
    throw new Error(data?.error || "Could not reach Encore. Please retry.");
  return data as T;
}
type Session = {
  admin: boolean;
  stripe: boolean;
  demo: boolean;
  suffix?: string;
  offline?: boolean;
};
let ready: Promise<Session> | undefined;
async function connect(): Promise<Session> {
  if (!hosted) return send("session", {});
  const fallback = { admin: true, demo: true, stripe: false, offline: true };
  try {
    if (
      localStorage.getItem("encore.sandbox.v1") &&
      !sessionStorage.getItem("encore-connected") &&
      !location.search.match(/[?&](connect|create|manage|event|show)=/)
    )
      return fallback;
  } catch {}
  try {
    const state = await send<Session>("session", {}, AbortSignal.timeout(8000));
    try {
      sessionStorage.setItem("encore-connected", "yes");
    } catch {}
    return state;
  } catch {
    // Choose the local demo before any write, never after an ambiguous checkout.
    return fallback;
  }
}
export function session() {
  return (ready ??= connect().catch((e) => {
    ready = undefined;
    throw e;
  }));
}
export async function api<T>(action: string, params: object = {}): Promise<T> {
  const state = await session();
  if (state.offline && action === "catalog") return [] as T;
  if (state.offline)
    return (await import("./sandbox")).sandbox<T>(action, params);
  if (action === "session" && hosted) return state as T;
  return send<T>(action, params);
}
