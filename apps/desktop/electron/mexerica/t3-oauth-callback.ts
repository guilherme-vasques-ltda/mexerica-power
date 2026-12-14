// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'

/** A one-use listener bound only to IPv4 loopback; never echoes OAuth values. */
export async function t3OAuthCallback(
  state: string,
  issuer: string,
  timeoutMs = 180_000,
  path = '/callback',
) {
  let accept!: (code: string) => void
  let reject!: (error: Error) => void
  const code = new Promise<string>((resolve, fail) => {
    accept = resolve
    reject = fail
  })

  // Registration/browser launch can fail before the caller starts awaiting the callback.
  void code.catch(() => {})
  let consumed = false
  const server = createServer((request, response) => {
    response.setHeader('Content-Type', 'text/plain; charset=utf-8')
    response.setHeader('Cache-Control', 'no-store')
    response.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'")
    response.setHeader('X-Content-Type-Options', 'nosniff')
    const address = server.address()
    const host = address && typeof address !== 'string' ? `127.0.0.1:${String(address.port)}` : ''
    let url: URL

    try {
      url = new URL(request.url ?? '/', `http://${host || '127.0.0.1'}`)
    } catch {
      response.writeHead(400).end('Invalid authorization callback.')

      return
    }
    const suppliedState = url.searchParams.get('state') ?? ''
    const stateBytes = Buffer.from(suppliedState)
    const expectedState = Buffer.from(state)
    const valid =
      request.method === 'GET' &&
      request.headers.host === host &&
      url.origin === `http://${host}` &&
      url.pathname === path &&
      request.url?.startsWith(`${path}?`) &&
      [...url.searchParams.keys()].every((key) => url.searchParams.getAll(key).length === 1) &&
      !consumed &&
      url.searchParams.getAll('state').length === 1 &&
      stateBytes.length === expectedState.length &&
      timingSafeEqual(stateBytes, expectedState)

    if (!valid) {
      response.writeHead(400).end('Invalid authorization callback.')

      return
    }
    consumed = true
    const result = url.searchParams.get('code')
    const validIssuer =
      url.searchParams.getAll('iss').length === 1 && url.searchParams.get('iss') === issuer

    if (
      !validIssuer ||
      url.searchParams.has('error') ||
      url.searchParams.getAll('code').length !== 1 ||
      !result ||
      result.length > 16_384
    ) {
      response.writeHead(400).end('Authorization was not completed.')
      reject(new Error('T3 authorization was not completed.'))

      return
    }
    response.end('Authorized. You can close this tab and return to Mexerica.')
    accept(result)
  })

  server.requestTimeout = 5_000
  server.headersTimeout = 5_000
  server.maxConnections = 8
  server.on('error', () => reject(new Error('T3 callback listener failed.')))
  await new Promise<void>((resolve, fail) => {
    server.once('error', fail)
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', fail)
      resolve()
    })
  })
  const address = server.address()

  if (!address || typeof address === 'string') {
    server.close()
    throw new Error('T3 callback listener failed.')
  }
  const timer = setTimeout(() => reject(new Error('T3 authorization timed out.')), timeoutMs)
  const close = () => {
    clearTimeout(timer)
    server.closeAllConnections()
    server.close()
    reject(new Error('T3 authorization closed.'))
  }

  return { redirectUri: `http://127.0.0.1:${String(address.port)}${path}`, code, close }
}
