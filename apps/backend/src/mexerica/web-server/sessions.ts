// A browser's session: an opaque cookie here, the API token sealed in Redis.
import { digest, newId } from './seal'

import type { Store } from './store'

export const SESSION_COOKIE = '__Host-mexerica'
export const IDLE_MS = 12 * 60 * 60_000
export const ABSOLUTE_MS = 7 * 24 * 60 * 60_000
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

  async function revoke(token: string) {
    // Written first, so a stop in the middle still ends it later.
    await store.hold(token, now())
    if (await endInApi(token)) await store.release(digest(token))
  }

  async function end(id: string) {
    const stored = await store.take<Stored>('session', id)

    if (stored) await revoke(stored.token)
  }

  return {
    async start(token: string): Promise<string> {
      const id = newId()
      const at = now()

      // The key lives the whole 7 days, so a session idle for too long can still be ended in the
      // API when its cookie comes back.
      await store.put('session', id, { token, startedAt: at, usedAt: at }, ABSOLUTE_MS)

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
      await store.replace('session', id, { ...stored, usedAt: at })

      return stored.token
    },
    end,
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
