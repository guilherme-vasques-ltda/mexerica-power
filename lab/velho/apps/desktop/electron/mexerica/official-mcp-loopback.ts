import { timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'

const FORWARDED = ['state', 'code', 'iss', 'error'] as const
const PATH = '/callback'

const same = (a: string, b: string) => {
  const [x, y] = [Buffer.from(a), Buffer.from(b)]

  return x.length === y.length && timingSafeEqual(x, y)
}

/**
 * Where a provider that only returns to the person's own computer sends the browser: a one-use
 * listener on IPv4 loopback. It hands the browser on to `next`, the server's own callback, which
 * finishes this sign-in like any other; nothing the provider sent is read, kept or shown here.
 */
export async function officialMcpLoopback(next: string, timeoutMs: number) {
  let expected: string | null = null
  const server = createServer((request, response) => {
    response.setHeader('Cache-Control', 'no-store')
    response.setHeader('Referrer-Policy', 'no-referrer')
    response.setHeader('X-Content-Type-Options', 'nosniff')
    const url = URL.parse(request.url ?? '', `http://127.0.0.1:${String(port)}`)
    const state = url?.searchParams.getAll('state') ?? []

    if (
      request.method !== 'GET' ||
      request.headers.host !== `127.0.0.1:${String(port)}` ||
      url?.pathname !== PATH ||
      expected === null ||
      state.length !== 1 ||
      !same(state[0] ?? '', expected)
    ) {
      response.writeHead(400).end()

      return
    }
    const target = new URL(next)

    for (const name of FORWARDED) {
      const values = url.searchParams.getAll(name)

      if (values.length === 1) target.searchParams.set(name, values.join(''))
    }
    expected = null
    response.once('close', close)
    response.writeHead(302, { Location: target.href, Connection: 'close' }).end()
  })

  server.requestTimeout = 5_000
  server.headersTimeout = 5_000
  server.maxConnections = 8
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  const port = address && typeof address === 'object' ? address.port : 0
  const timer = setTimeout(close, timeoutMs)

  timer.unref()

  function close() {
    clearTimeout(timer)
    server.close()
    server.closeAllConnections()
  }

  return {
    port,
    close,
    /** Only the return carrying this sign-in's state is handed on, and only once. */
    expect: (state: string) => {
      expected = state
    },
  }
}
