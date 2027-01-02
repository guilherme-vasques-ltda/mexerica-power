import { PageAccessError } from '../shared/mexerica/page-access.ts'

import { API_ORIGIN } from './api-origin.ts'
import { passGate } from './gate.ts'
import { endLeftSession, signedOut } from './left-session.ts'

const SIGN_IN = /^\/auth\/(email\/verify-code|password\/(sign-in|set)|mfa\/verify)$/u

/** The sign-in being answered now, and how many were: each ends the session before it. */
let entering: Promise<unknown> | null = null
let entered = 0

/** Sends what the shared code asks of the backend to this page's own `/api`. */
export const pageFetch =
  (send: typeof fetch): typeof fetch =>
  async (input, init = {}) => {
    const url = input instanceof Request ? input.url : String(input)

    if (!url.startsWith(`${API_ORIGIN}/`)) return send(input, init)

    // Nothing goes as the account that left.
    if (signedOut()) await endLeftSession()
    const path = url.slice(API_ORIGIN.length)
    const headers = new Headers(init.headers ?? (input instanceof Request ? input.headers : {}))

    // The session is the cookie. The header makes every request one a plain form cannot send.
    headers.delete('authorization')
    headers.set('x-mexerica-web', '1')
    const go = () =>
      send(`/api${path}`, { ...init, headers, credentials: 'same-origin', redirect: 'manual' })
    const method = init.method ?? (input instanceof Request ? input.method : 'GET')
    let answer: Response

    if (method === 'POST' && SIGN_IN.test(path)) {
      const attempt = go().finally(() => {
        entered++
        if (entering === attempt) entering = null
      })

      entering = attempt
      answer = await attempt
    } else {
      const before = entered

      answer = await go()
      // Read with the session a sign-in was replacing: the new one answers. Only a read is asked
      // again, as the sign-in may be another person's.
      if (answer.status === 401 && method === 'GET' && (entering || entered !== before)) {
        void answer.body?.cancel().catch(() => undefined)
        await entering?.catch(() => undefined)
        answer = await go()
      }
    }

    passGate(answer)
    // A message refused because the sign-in ended stays in this browser, like one the gate stopped.
    if (answer.status === 401 && path === '/agent/chat') {
      void answer.body?.cancel().catch(() => undefined)
      throw new PageAccessError()
    }

    return answer
  }
