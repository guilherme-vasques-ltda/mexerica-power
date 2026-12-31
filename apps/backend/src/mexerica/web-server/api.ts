// Everything under `/api`.
import { signVisitor, WEB_CLIENT_HEADER } from '@/mexerica/web-client-channel'

import { apiPath, isPassed } from './allowed'
import { clearCookie, readCookie } from './cookies'
import { forward, sentHeaders } from './forward'
import { isFromThisPage } from './guard'
import { DATA_HEADERS, refusal } from './headers'
import { SESSION_COOKIE } from './sessions'

import type { Sessions } from './sessions'
import type { WebServerConfig } from '@/config/web'
import type { Visitor } from '@/mexerica/web-client-channel'

/** Asked before anyone is signed in. */
const OPEN = new Set(['GET /auth/social/login', 'POST /auth/email/request-code'])

export type ApiDeps = {
  config: Pick<WebServerConfig, 'apiUrl' | 'origin' | 'ipKey'>
  sessions: Sessions
}

export function createApi({ config, sessions }: ApiDeps) {
  /** Whether the API itself no longer takes the token, told apart from a refusal of one route. */
  async function refused(token: string) {
    const me = await fetch(`${config.apiUrl}/auth/me`, {
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(5000),
    }).catch(() => null)

    await me?.body?.cancel()

    return me?.status === 401
  }

  const signed = (headers: Headers, method: string, target: URL, visitor: Visitor) =>
    headers.set(
      WEB_CLIENT_HEADER,
      signVisitor(config.ipKey, method, `${target.pathname}${target.search}`, visitor),
    )

  return async (request: Request, url: URL, visitor: Visitor): Promise<Response> => {
    if (!isFromThisPage(request, config.origin))
      return refusal(403, 'forbidden_origin', 'This request did not come from Mexerica')
    if (request.headers.has('upgrade'))
      return refusal(400, 'upgrade_refused', 'Not available in the browser')
    const path = apiPath(url.pathname)
    const id = readCookie(request, SESSION_COOKIE)

    if (path === '/auth/sessions/current' && request.method === 'DELETE') {
      if (id) await sessions.end(id)

      return new Response(null, {
        status: 204,
        headers: { ...DATA_HEADERS, 'set-cookie': clearCookie(SESSION_COOKIE) },
      })
    }
    if (path === null || !(path === '/auth/email/request-code' || isPassed(request.method, path)))
      return refusal(404, 'not_found', 'Not found')
    const token = id ? await sessions.use(id) : null
    const open = OPEN.has(`${request.method} ${path}`)

    if (!token && !open)
      return refusal(401, 'unauthorized', 'Sign in to continue', {
        'set-cookie': clearCookie(SESSION_COOKIE),
      })
    const headers = sentHeaders(request.headers)
    const target = new URL(`${config.apiUrl}${path}${url.search}`)

    signed(headers, request.method, target, visitor)
    if (token) headers.set('authorization', `Bearer ${token}`)
    const answer = await forward(request, target.href, headers)

    if (answer.status === 401 && id && token && (await refused(token))) {
      await sessions.forget(id)
      answer.headers.append('set-cookie', clearCookie(SESSION_COOKIE))
    }

    return answer
  }
}
