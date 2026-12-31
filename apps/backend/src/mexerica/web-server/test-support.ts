// A real Redis (Valkey) user held to the same rules as in production.
import Redis from 'ioredis'

import { REDIS_USER_RULES } from './store'

export const REDIS_URL = process.env.TEST_REDIS_URL

export async function limitedRedisUser(name: string) {
  const admin = new Redis(REDIS_URL!)
  const password = `test-${crypto.randomUUID()}`

  await admin.call('ACL', 'SETUSER', name, 'reset', 'on', `>${password}`, ...REDIS_USER_RULES.split(' '))
  const url = new URL(REDIS_URL!)

  url.username = name
  url.password = password

  return {
    admin,
    url: url.toString(),
    async close() {
      await admin.call('ACL', 'DELUSER', name)
      admin.disconnect()
    },
  }
}

/** Every key the server wrote, with its raw value. */
export async function webKeys(admin: Redis) {
  const out: Record<string, string> = {}

  for (const key of await admin.keys('mexerica:web:*'))
    out[key] =
      (await admin.type(key)) === 'hash'
        ? JSON.stringify(await admin.hgetall(key))
        : ((await admin.get(key)) ?? '')

  return out
}
