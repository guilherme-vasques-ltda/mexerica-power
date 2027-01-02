// The only place that talks to Redis. Nothing is kept in this process: with Redis out, every call
// throws StoreUnavailable and the person is asked to try again.
import Redis from 'ioredis'

import { digest, seal, unseal } from './seal'

/** The Redis user of the page's server may do this and nothing else. */
export const REDIS_USER_RULES =
  'resetkeys ~mexerica:web:* resetchannels -@all +get +set +getdel +del +hset +hgetall +hdel'

/** `session` signs a browser in; `mfa` and `oauth` hold a sign-in that is not done; `replaced` marks
 * a session that a later sign-in took the place of. */
export type Kind = 'session' | 'mfa' | 'oauth' | 'replaced'

const PENDING = 'mexerica:web:pending'

export class StoreUnavailable extends Error {}

export function createStore(url: string, secret: string) {
  const redis = new Redis(url, {
    // Its INFO is not among the commands the user may run.
    enableReadyCheck: false,
    maxRetriesPerRequest: 1,
    commandTimeout: 2000,
    connectTimeout: 2000,
    retryStrategy: (attempt) => Math.min(attempt * 100, 2000),
  })
  let reported = false

  // The name only: a message can carry the address and password of the server.
  redis.on('error', (error) => {
    if (!reported) console.error(`web: redis unavailable (${error.name})`)
    reported = true
  })
  redis.on('ready', () => {
    reported = false
  })

  const reach = async <T>(command: () => Promise<T>): Promise<T> => {
    try {
      return await command()
    } catch {
      throw new StoreUnavailable('Redis did not answer')
    }
  }
  const nameOf = (kind: Kind, id: string) => `mexerica:web:${kind}:${digest(id)}`
  const opened = <T>(kind: Kind, id: string, sealed: string | null) =>
    sealed === null ? null : unseal<T>(id, secret, nameOf(kind, id), sealed)
  const sealed = (kind: Kind, id: string, value: unknown) =>
    seal(id, secret, nameOf(kind, id), value)

  return {
    async put(kind: Kind, id: string, value: unknown, ttlMs: number) {
      await reach(() => redis.set(nameOf(kind, id), sealed(kind, id, value), 'PX', ttlMs))
    },
    async read<T>(kind: Kind, id: string) {
      return opened<T>(kind, id, await reach(() => redis.get(nameOf(kind, id))))
    },
    /** Once: of two callers at the same moment, one gets the value. */
    async take<T>(kind: Kind, id: string) {
      return opened<T>(kind, id, await reach(() => redis.getdel(nameOf(kind, id))))
    },
    /** Never brings back what was removed meanwhile, and keeps its time to live. */
    async replace(kind: Kind, id: string, value: unknown) {
      await reach(() => redis.set(nameOf(kind, id), sealed(kind, id, value), 'KEEPTTL', 'XX'))
    },
    async drop(kind: Kind, id: string) {
      await reach(() => redis.del(nameOf(kind, id)))
    },
    /** A token still to be ended in the API, sealed with the server's secret alone. */
    async hold(token: string, since: number) {
      const field = digest(token)

      await reach(() =>
        redis.hset(PENDING, field, seal(secret, secret, `${PENDING}:${field}`, { token, since })),
      )
    },
    async held() {
      const all = await reach(() => redis.hgetall(PENDING))

      return Object.entries(all).map(([field, value]) => ({
        field,
        ...unseal<{ token: string; since: number }>(secret, secret, `${PENDING}:${field}`, value),
      }))
    },
    async release(field: string) {
      await reach(() => redis.hdel(PENDING, field))
    },
    close: () => redis.disconnect(),
  }
}

export type Store = ReturnType<typeof createStore>
