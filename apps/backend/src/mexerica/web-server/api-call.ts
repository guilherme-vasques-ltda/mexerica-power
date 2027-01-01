// The requests this server makes of the API on its own account, as part of a sign-in.
import { signVisitor, WEB_CLIENT_HEADER } from '@/mexerica/web-client-channel'

import { sentHeaders, webClientRefused } from './forward'

import type { WebServerConfig } from '@/config/web'
import type { Visitor } from '@/mexerica/web-client-channel'

export type ApiConfig = Pick<WebServerConfig, 'apiUrl' | 'ipKey'>

/** The headers of a browser's request as they go to the API, with where the browser is, signed. */
export function apiHeaders(
  config: ApiConfig,
  request: Request,
  visitor: Visitor,
  method: string,
  target: URL,
): Headers {
  const headers = sentHeaders(request.headers)

  headers.set(
    WEB_CLIENT_HEADER,
    signVisitor(config.ipKey, method, `${target.pathname}${target.search}`, visitor),
  )

  return headers
}

/** Posts JSON; a Response is the refusal to hand to the browser when the API gave no answer. */
export async function postApi(
  config: ApiConfig,
  request: Request,
  visitor: Visitor,
  path: string,
  body: unknown,
) {
  const target = new URL(`${config.apiUrl}${path}`)
  const headers = apiHeaders(config, request, visitor, 'POST', target)

  headers.delete('content-length')
  headers.set('content-type', 'application/json')
  const answer = await fetch(target, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    redirect: 'manual',
    signal: AbortSignal.timeout(20_000),
  })
  const refused = webClientRefused(answer)

  if (refused) return refused
  const data = (await answer.json().catch(() => null)) as {
    token?: unknown
    error?: { code?: unknown; details?: { mfaToken?: unknown } }
  } | null

  return { status: answer.status, retryAfter: answer.headers.get('retry-after'), data }
}
