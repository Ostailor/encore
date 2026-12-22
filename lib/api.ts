async function send<T>(action: string, params: object): Promise<T> {
  const response = await fetch("/api/" + action, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok)
    throw new Error(data?.error || "Could not reach Encore. Please retry.");
  return data as T;
}
// Avoid issuing two guest identities when multiple panels load together.
let ready: Promise<unknown> | undefined;
export async function api<T>(action: string, params: object = {}): Promise<T> {
  ready ??= send("session", {}).catch((e) => {
    ready = undefined;
    throw e;
  });
  await ready;
  return send<T>(action, params);
}
