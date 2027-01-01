// What one server keeps for a while and another may need, such as after the first one is replaced
// (MEP-2656). Without Redis there is one server, so its own memory is enough and nothing is kept here.
import { redisEnabled, withRedis } from '@/lib/redis'

const key = (name: string) => `atlas:kept:${name}`

export async function keepShared(name: string, value: unknown, ttlMs: number): Promise<void> {
  if (!redisEnabled()) return
  await withRedis((redis) => redis.set(key(name), JSON.stringify(value), 'PX', ttlMs))
}

/** Null when it was never kept, is over or Redis did not answer. */
export async function readShared<T>(name: string): Promise<T | null> {
  if (!redisEnabled()) return null
  const raw = await withRedis((redis) => redis.get(key(name)))

  return raw === null ? null : (JSON.parse(raw) as T)
}

/** Reads it and removes it at once, so a single server gets it. */
export async function takeShared<T>(name: string): Promise<T | null> {
  if (!redisEnabled()) return null
  const raw = await withRedis((redis) => redis.getdel(key(name)))

  return raw === null ? null : (JSON.parse(raw) as T)
}
