import { PageAccessError } from '../shared/mexerica/page-access.ts'

import { API_ORIGIN } from './api-origin.ts'
import { passGate } from './gate.ts'
import { endLeftSession, signedOut } from './left-session.ts'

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
    const answer = await send(`/api${path}`, {
      ...init,
      headers,
      credentials: 'same-origin',
      redirect: 'manual',
    })

    passGate(answer)
    // A message refused because the sign-in ended stays in this browser, like one the gate stopped.
    if (answer.status === 401 && path === '/agent/chat') {
      void answer.body?.cancel().catch(() => undefined)
      throw new PageAccessError()
    }

    return answer
  }
