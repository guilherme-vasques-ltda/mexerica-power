// One request passed on to the API, once. Nothing the browser sent to say who or where it is goes
// with it.
import { DATA_HEADERS, refusal } from './headers'
import { guardStream, holdsToken } from './token-guard'

const SENT = new Set([
  'accept',
  'accept-language',
  'content-type',
  'content-length',
  'if-match',
  'if-none-match',
  'idempotency-key',
  'last-event-id',
  'range',
  'user-agent',
  'x-request-id',
])
const BACK = new Set([
  'accept-ranges',
  'content-disposition',
  'content-length',
  'content-range',
  'content-type',
  'etag',
  'retry-after',
  'x-request-id',
  'x-ratelimit-limit',
  'x-ratelimit-remaining',
  'x-ratelimit-reset',
])
const OURS = /^x-(?:mexerica|nuphos)-/u
/** Opened as a page these would run on this address; they are only ever saved. */
const DOCUMENT = /^(?:text\/html|image\/svg|application\/(?:xhtml|xml)|text\/xml)/iu

export function sentHeaders(browser: Headers): Headers {
  const headers = new Headers()

  browser.forEach((value, name) => {
    // `x-mexerica-web*` is between the page and this server, and this server and the API.
    if (SENT.has(name) || (OURS.test(name) && !name.startsWith('x-mexerica-web')))
      headers.set(name, value)
  })
  headers.set('accept-encoding', 'identity')

  return headers
}

function backHeaders(answer: Headers): Headers {
  const headers = new Headers(DATA_HEADERS)

  answer.forEach((value, name) => {
    if ((BACK.has(name) || OURS.test(name)) && !holdsToken(value)) headers.set(name, value)
  })
  if (DOCUMENT.test(headers.get('content-type') ?? ''))
    headers.set('content-disposition', 'attachment')

  return headers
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
