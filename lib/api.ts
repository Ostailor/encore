const hosted = process.env.NEXT_PUBLIC_SHOWCASE === "true";
async function send<T>(
  action: string,
  params: object,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch("/api/" + action, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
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
    if (localStorage.getItem("encore.sandbox.v1")) return fallback;
  } catch {}
  try {
    return await send("session", {}, AbortSignal.timeout(8000));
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
  if (state.offline)
    return (await import("./sandbox")).sandbox<T>(action, params);
  if (action === "session" && hosted) return state as T;
  return send<T>(action, params);
}
