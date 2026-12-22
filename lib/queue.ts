import Redis from "ioredis";
const cache = globalThis as typeof globalThis & { encoreRedis?: Redis };
function redis() {
  if (!process.env.REDIS_URL) throw Error("Redis is not configured.");
  return (cache.encoreRedis ??= new Redis(process.env.REDIS_URL, {
    maxRetriesPerRequest: 1,
    connectTimeout: 2500,
  }));
}

// The admission decision, queue order, and expiring leases share one atomic operation.
// The heartbeat set lets us evict abandoned tabs without changing their original rank.
const join = `
local waiting, pulse, active, seq = unpack(KEYS)
local uid = ARGV[1]
local now = tonumber(redis.call('time')[1])
redis.call('zremrangebyscore',active, '-inf', now)
for _,id in ipairs(redis.call('zrangebyscore', pulse, '-inf', now-15)) do
 redis.call('zrem',waiting,id)
 redis.call('zrem',pulse,id)
end
if redis.call('zscore',active,uid) then
 redis.call('zadd',active,now+720,uid)
 redis.call('expire',active,730)
 return 0
end
local new = not redis.call('zscore',waiting,uid)
if new then redis.call('zadd',waiting,redis.call('incr',seq),uid) end
redis.call('zadd',pulse,now,uid)
for _,k in ipairs({waiting,pulse,seq}) do redis.call('expire',k,60) end
local rank = redis.call('zrank',waiting,uid)
if not new and rank==0 and redis.call('zcard',active)<tonumber(ARGV[2]) then
 redis.call('zrem',waiting,uid)
 redis.call('zrem',pulse,uid)
 redis.call('zadd',active,now+720,uid)
 redis.call('expire',active,730)
 return 0
end
return rank+1`;
export async function queue(event: string, uid: string) {
  const base = "encore:{" + event + "}:";
  const position = Number(
    await redis().eval(
      join,
      4,
      ...["wait", "pulse", "active", "seq"].map((s) => base + s),
      uid,
      Number(process.env.QUEUE_CAPACITY || 20),
    ),
  );
  return { position, admitted: position === 0 };
}
export async function admitted(event: string, uid: string) {
  const r = redis();
  const [now] = await r.time();
  return (
    Number(await r.zscore("encore:{" + event + "}:active", uid)) > Number(now)
  );
}
export async function limitLogin() {
  const key = "encore:login:" + Math.floor(Date.now() / 60000);
  const count = await redis().incr(key);
  if (count === 1) await redis().expire(key, 65);
  return count <= 10;
}

export async function leaveQueue(event: string, uid: string) {
  const base = "encore:{" + event + "}:";
  await redis()
    .multi()
    .zrem(base + "wait", uid)
    .zrem(base + "pulse", uid)
    .zrem(base + "active", uid)
    .exec();
}
