// What every way in ends with: a session for the browser, or the step for the second factor. The
// API's token and its second factor challenge stay here.
import { clearCookie, cookie, readCookie } from './cookies'
import { newId } from './seal'
import { KEEP_MS, SESSION_COOKIE } from './sessions'

import type { Sessions } from './sessions'
import type { Store } from './store'

export const MFA_COOKIE = '__Host-mexerica-mfa'
const MFA_SECONDS = 600

/** What the page holds where the Desktop holds the challenge. */
export const PAGE_CHALLENGE = 'web-session'
/** What the page holds where the Desktop holds the token. */
export const PAGE_TOKEN = 'web-session'

/** `before` is the token of the session the browser had, to end once the new one stands. */
export type Challenge = { mfaToken: string; before: string | null }

export function createEntry(store: Store, sessions: Sessions) {
  return {
    /** A new number at every sign-in; the session the browser had ends here and in the API. */
    async signIn(request: Request, headers: Headers, token: string, before: string | null) {
      const id = await sessions.start(token)
      const old = readCookie(request, SESSION_COOKIE)

      if (old) await sessions.replace(old)
      if (before && before !== token) await sessions.revoke(before)
      headers.append('set-cookie', cookie(SESSION_COOKIE, id, KEEP_MS / 1000))
      headers.append('set-cookie', clearCookie(MFA_COOKIE))
    },
    async challenge(headers: Headers, challenge: Challenge) {
      const id = newId()

      await store.put('mfa', id, challenge, MFA_SECONDS * 1000)
      headers.append('set-cookie', cookie(MFA_COOKIE, id, MFA_SECONDS))
    },
    async pendingChallenge(request: Request) {
      const id = readCookie(request, MFA_COOKIE)
      const found = id ? await store.read<Challenge>('mfa', id) : null

      return found ? { ...found, done: () => store.drop('mfa', id!) } : null
    },
    /** The token of the session this request comes with, live or not. */
    async held(request: Request) {
      const id = readCookie(request, SESSION_COOKIE)

      return id ? sessions.use(id) : null
    },
  }
}

export type Entry = ReturnType<typeof createEntry>
