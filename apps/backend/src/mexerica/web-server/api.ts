// Everything under `/api`.
import { apiPath } from './allowed'
import { apiHeaders } from './api-call'
import { withoutKeys } from './app-only'
import { clearCookie, readCookie } from './cookies'
import { createEntry } from './entry'
import { forward } from './forward'
import { isFromThisPage } from './guard'
import { DATA_HEADERS, refusal } from './headers'
import { SESSION_COOKIE } from './sessions'
import { createSignIn, SIGN_INS } from './sign-in'
import { createSocial } from './social'
import { createStoredFile, STORED_FILE_PATH } from './stored-file'

import type { IsPassed } from './allowed'
import type { Sessions } from './sessions'
import type { Store } from './store'
import type { WebServerConfig } from '@/config/web'
import type { Visitor } from '@/mexerica/web-client-channel'

/** Asked before anyone is signed in. */
const OPEN = new Set(['GET /auth/social/login', 'POST /auth/email/request-code'])

export type ApiDeps = {
  config: Pick<WebServerConfig, 'apiUrl' | 'apiPublicUrl' | 'origin' | 'ipKey'>
  sessions: Sessions
  store: Store
  isPassed: IsPassed
}

export function createApi({ config, sessions, store, isPassed }: ApiDeps) {
  const entry = createEntry(store, sessions)
  const signIn = createSignIn(config, entry)
  const social = createSocial({ config, store, entry })
  const storedFile = createStoredFile(config, isPassed)

  /** Whether the API itself no longer takes the token, told apart from a refusal of one route. */
  async function refused(token: string) {
    const me = await fetch(`${config.apiUrl}/auth/me`, {
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(5000),
    }).catch(() => null)

    await me?.body?.cancel()

    return me?.status === 401
  }

  return async (request: Request, url: URL, visitor: Visitor): Promise<Response> => {
    // The way back from a provider is a navigation: no header of the page's script can come with it.
    if (url.pathname.startsWith('/api/web-auth/')) return social(request, url, visitor)
    if (!isFromThisPage(request, config.origin))
      return refusal(403, 'forbidden_origin', 'This request did not come from Mexerica')
    if (request.headers.has('upgrade'))
      return refusal(400, 'upgrade_refused', 'Not available in the browser')
    const path = apiPath(url.pathname)
    const id = readCookie(request, SESSION_COOKIE)

    if (url.pathname === STORED_FILE_PATH && request.method === 'GET') {
      const held = id ? await sessions.use(id) : null

      return held
        ? storedFile(request, url, visitor, held)
        : refusal(401, 'unauthorized', 'Sign in to continue')
    }
    if (path !== null && request.method === 'POST' && Object.hasOwn(SIGN_INS, path))
      return signIn(request, path, visitor)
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
    const passed = await withoutKeys(request, path)

    if (passed instanceof Response) return passed
    const target = new URL(`${config.apiUrl}${path}${url.search}`)
    const headers = apiHeaders(config, request, visitor, request.method, target)

    if (token) headers.set('authorization', `Bearer ${token}`)
    const answer = await forward(passed, target.href, headers)

    if (
      answer.status === 401 &&
      id &&
      token &&
      (await refused(token)) &&
      !(await sessions.replaced(id))
    ) {
      await sessions.forget(id)
      answer.headers.append('set-cookie', clearCookie(SESSION_COOKIE))
    }

    return answer
  }
}
