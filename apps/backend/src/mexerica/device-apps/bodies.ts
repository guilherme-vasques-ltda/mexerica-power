// What a call to an iPhone carries (MEP-194): its arguments on the way out and the iPhone's answer
// on the way back. Both are the person's own content, so they never touch the database: they live
// in Redis, under a short TTL, and are read once with GETDEL. Without Redis there is nowhere to put
// them, and the iPhone answers `unsupported`.
import { redisEnabled, withRedis } from '@/lib/redis'

import type { DeviceAppCall, DeviceAppResult } from './transport'

export type DeviceAppBodyStore = {
  /** Whether a call may go to an iPhone at all. */
  available: () => boolean
  putCall: (call: DeviceAppCall, ttlMs: number) => Promise<boolean>
  /** The call's body, once; null when it was taken or expired. */
  takeCall: (id: string) => Promise<DeviceAppCall | null>
  putResult: (id: string, result: DeviceAppResult, ttlMs: number) => Promise<boolean>
  /** The iPhone's answer, once; null when it was taken or expired. */
  takeResult: (id: string) => Promise<DeviceAppResult | null>
  /** Forgets both sides of a call. */
  drop: (id: string) => Promise<void>
}

const callKey = (id: string) => `mexerica:device-app:call:${id}`
const resultKey = (id: string) => `mexerica:device-app:result:${id}`

const put = async (key: string, value: unknown, ttlMs: number) =>
  (await withRedis((c) => c.set(key, JSON.stringify(value), 'PX', ttlMs))) === 'OK'

/** The value once, then gone; null when it was taken, expired or unreadable. */
async function take(key: string): Promise<unknown> {
  const raw = await withRedis((c) => c.getdel(key))

  if (raw === null) return null
  try {
    return JSON.parse(raw) as unknown
  } catch {
    return null
  }
}

export function redisDeviceAppBodyStore(): DeviceAppBodyStore {
  return {
    available: redisEnabled,
    putCall: (call, ttlMs) => put(callKey(call.id), call, ttlMs),
    takeCall: async (id) => (await take(callKey(id))) as DeviceAppCall | null,
    putResult: (id, result, ttlMs) => put(resultKey(id), result, ttlMs),
    takeResult: async (id) => (await take(resultKey(id))) as DeviceAppResult | null,
    drop: async (id) => {
      await withRedis((c) => c.del(callKey(id), resultKey(id)))
    },
  }
}
