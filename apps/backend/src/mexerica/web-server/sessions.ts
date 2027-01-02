// A browser's session: an opaque cookie here, the API token sealed in Redis.
import { digest, newId } from './seal'

import type { Store } from './store'

export const SESSION_COOKIE = '__Host-mexerica'
export const IDLE_MS = 12 * 60 * 60_000
export const ABSOLUTE_MS = 7 * 24 * 60 * 60_000
/** How long the key and the cookie live: the API's own idle limit, so that a browser that comes
 * back after its session ran out still brings the number that ends it there. */
export const KEEP_MS = 14 * 24 * 60 * 60_000
/** The last use is written at most this often; a page asks more than once a second. */
const TOUCH_MS = 60_000
/** Longer than a request sent before the sign-in that replaced its session waits for an answer. */
const REPLACED_MS = 10 * 60_000
/** A session of the API lasts at most this long, so nothing older is left to end. */
const API_SESSION_MS = 30 * 24 * 60 * 60_000

type Stored = { token: string; startedAt: number; usedAt: number }

export function createSessions(store: Store, apiUrl: string, now: () => number = Date.now) {
  /** True once the API no longer knows the token. */
  async function endInApi(token: string): Promise<boolean> {
    try {
      const answer = await fetch(`${apiUrl}/auth/sessions/current`, {
        method: 'DELETE',
        headers: { authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(5000),
        redirect: 'manual',
      })

      return answer.ok || answer.status === 401
    } catch {
      return false
    }
  }

  /** Held first: with Redis or the API out in the middle, the token is not lost. */
  async function end(id: string) {
    const stored = await store.read<Stored>('session', id)

    if (!stored) return
    await store.hold(stored.token, now())
    await store.drop('session', id)
    if (await endInApi(stored.token)) await store.release(digest(stored.token))
  }

  /** Ends in the API a token this server is about to stop holding. */
  async function revoke(token: string) {
    await store.hold(token, now())
    if (await endInApi(token)) await store.release(digest(token))
  }

  return {
    revoke,
    async start(token: string): Promise<string> {
      const id = newId()
      const at = now()

      await store.put('session', id, { token, startedAt: at, usedAt: at }, KEEP_MS)

      return id
    },
    /** The token of a live session; one past its time is ended here and in the API. */
    async use(id: string): Promise<string | null> {
      const stored = await store.read<Stored>('session', id)

      if (!stored) return null
      const at = now()

      if (at - stored.usedAt >= IDLE_MS || at - stored.startedAt >= ABSOLUTE_MS) {
        await end(id)

        return null
      }
      if (at - stored.usedAt >= TOUCH_MS)
        await store.replace('session', id, { ...stored, usedAt: at })

      return stored.token
    },
    end,
    /** The browser signed in again: a late refusal of this session is not the new one's. */
    replace: (id: string) => store.put('replaced', id, true, REPLACED_MS),
    replaced: async (id: string) => (await store.read<true>('replaced', id)) === true,
    /** Signs out what the API already refused. */
    forget: (id: string) => store.drop('session', id),
    /** Ends again in the API what it could not take before. */
    async retryPending() {
      for (const { field, token, since } of await store.held()) {
        if (!token || now() - (since ?? 0) > API_SESSION_MS || (await endInApi(token)))
          await store.release(field)
      }
    },
  }
}

export type Sessions = ReturnType<typeof createSessions>
