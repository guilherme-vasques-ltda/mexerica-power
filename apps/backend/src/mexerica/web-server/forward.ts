// One request passed on to the API, once. Nothing the browser sent to say who or where it is goes
// with it.
import { WEB_CLIENT_REFUSED } from '@/mexerica/web-client-channel'

import { DATA_HEADERS, refusal } from './headers'
import passed from './passed-headers.json'
import { guardStream, holdsToken } from './token-guard'

// Names, never prefixes: a header the API starts to trust tomorrow is not the browser's to set.
const SENT = new Set(passed.sent)
const BACK = new Set(passed.back)
/** Opened as a page these would run on this address; they are only ever saved. */
const DOCUMENT = /^(?:text\/html|image\/svg|application\/(?:xhtml|xml)|text\/xml)/iu

export function sentHeaders(browser: Headers): Headers {
  const headers = new Headers()

  browser.forEach((value, name) => {
    if (SENT.has(name)) headers.set(name, value)
  })
  headers.set('accept-encoding', 'identity')

  return headers
}

function backHeaders(answer: Headers): Headers {
  const headers = new Headers(DATA_HEADERS)

  answer.forEach((value, name) => {
    if (BACK.has(name) && !holdsToken(value)) headers.set(name, value)
  })
  if (DOCUMENT.test(headers.get('content-type') ?? ''))
    headers.set('content-disposition', 'attachment')

  return headers
}

/** The API did not take this server's signature: a key or a clock, for the operator to mend. */
export function webClientRefused(answer: Response): Response | null {
  if (!answer.headers.has(WEB_CLIENT_REFUSED)) return null
  console.error('web: the API refused the signed address; check MEXERICA_WEB_IP_KEY and the clocks')
  void answer.body?.cancel().catch(() => undefined)

  return refusal(503, 'try_again', 'Try again in a moment', { 'retry-after': '5' })
}

export async function forward(
  request: Request,
  target: string,
  headers: Headers,
): Promise<Response> {
  const gone = new AbortController()

  request.signal.addEventListener('abort', () => gone.abort())
  let answer: Response

  try {
    answer = await fetch(target, {
      method: request.method,
      headers,
      body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
      redirect: 'manual',
      signal: gone.signal,
      // A conversation stays open for as long as the turn takes, and a write is never sent twice.
      keepalive: false,
      timeout: false,
      decompress: false,
    } as RequestInit)
  } catch {
    return refusal(502, 'backend_unreachable', 'Try again in a moment')
  }
  const misled = webClientRefused(answer)

  if (misled) return misled
  if (answer.headers.has('content-encoding')) {
    gone.abort()

    return refusal(502, 'bad_gateway', 'Try again in a moment')
  }
  const body = answer.body
    ? guardStream(answer.body, () => {
        console.error('web: an answer carried a session token and was cut')
        gone.abort()
      })
    : null

  return new Response(body, { status: answer.status, headers: backHeaders(answer.headers) })
}
