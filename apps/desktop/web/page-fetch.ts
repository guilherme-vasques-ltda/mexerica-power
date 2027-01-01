import { PageAccessError, pageAccess } from '../shared/mexerica/page-access.ts'

import { API_ORIGIN } from './api-origin.ts'

/** The page's server never redirects a call and refuses in JSON: anything else is a gate before it. */
const fromGate = (answer: Response) =>
  answer.type === 'opaqueredirect' ||
  ((answer.status === 401 || answer.status === 403) &&
    /^text\/html/iu.test(answer.headers.get('content-type') ?? ''))

/** Sends what the shared code asks of the backend to this page's own `/api`. */
export const pageFetch =
  (send: typeof fetch): typeof fetch =>
  async (input, init = {}) => {
    const url = input instanceof Request ? input.url : String(input)

    if (!url.startsWith(`${API_ORIGIN}/`)) return send(input, init)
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
    const gate = fromGate(answer)

    pageAccess.report(gate)
    // A message refused because the sign-in ended stays in this browser, like one the gate stopped.
    if (gate || (answer.status === 401 && path === '/agent/chat')) {
      void answer.body?.cancel().catch(() => undefined)
      throw new PageAccessError()
    }

    return answer
  }
