import assert from 'node:assert/strict'
import { request } from 'node:http'
import { mock, test } from 'node:test'

const calls: { route: string; body?: unknown }[] = []
let reply = (_body: unknown): unknown => ({})

mock.module('../atlas/client.ts', {
  namedExports: {
    call: async (_method: string, route: string, body: unknown) => {
      calls.push({ route, body })

      return reply(body)
    },
  },
})
mock.module('../account-request.ts', {
  namedExports: {
    signedIn: async () => ({
      token: 't',
      api: 'https://api.test/',
      signal: new AbortController().signal,
    }),
  },
})

const { officialMcpLoopback } = await import('./official-mcp-loopback.ts')
const { LOOPBACK_IDS } = await import('../../shared/mexerica/official-mcp-loopback.ts')
const flow = await import('./official-mcp.ts')
const NEXT = 'https://api.test/official-mcp/callback/otto'

const get = (port: number, path: string, options: { method?: string; host?: string } = {}) =>
  new Promise<{ status?: number; location?: string }>((resolve, reject) => {
    request(
      {
        host: '127.0.0.1',
        port,
        path,
        agent: false,
        method: options.method ?? 'GET',
        headers: options.host ? { Host: options.host } : {},
      },
      (response) => {
        response.resume()
        resolve({ status: response.statusCode, location: response.headers.location })
      },
    )
      .on('error', reject)
      .end()
  })

test('the return is handed on once to the server callback, with only what it needs', async () => {
  const loopback = await officialMcpLoopback(NEXT, 5000)

  loopback.expect('s1')
  assert.deepEqual(
    await get(loopback.port, '/callback?state=s1&code=c%201&next=https://evil.test'),
    {
      status: 302,
      location: `${NEXT}?state=s1&code=c+1`,
    },
  )
  await assert.rejects(get(loopback.port, '/callback?state=s1&code=c'))
})

test('a refusal at the provider reaches the server too', async () => {
  const loopback = await officialMcpLoopback(NEXT, 5000)

  loopback.expect('s1')
  assert.equal(
    (await get(loopback.port, '/callback?state=s1&error=access_denied')).location,
    `${NEXT}?state=s1&error=access_denied`,
  )
})

test('anything else is refused and the real return still works', async () => {
  const loopback = await officialMcpLoopback(NEXT, 5000)

  assert.equal((await get(loopback.port, '/callback?state=s1&code=c')).status, 400)
  loopback.expect('s1')
  for (const [path, options] of [
    ['/callback?state=other&code=c'],
    ['/callback?state=s1&state=s1&code=c'],
    ['/callback?code=c'],
    ['/?state=s1&code=c'],
    ['/callback?state=s1&code=c', { method: 'POST' }],
    ['/callback?state=s1&code=c', { host: 'evil.test' }],
  ] as const)
    assert.equal((await get(loopback.port, path, options)).status, 400, path)
  assert.equal((await get(loopback.port, '/callback?state=s1&code=c')).status, 302)
})

test('the listener closes when the time is up', async () => {
  const loopback = await officialMcpLoopback(NEXT, 20)

  await new Promise((resolve) => setTimeout(resolve, 80))
  await assert.rejects(get(loopback.port, '/callback?state=s1&code=c'))
})

test('a sign-in gives the server its port, and a newer one or a refused start closes it', async () => {
  ;(LOOPBACK_IDS as Set<string>).add('otto')
  try {
    reply = () => ({ authorizeUrl: 'https://otto.doti.gg/authorize?state=s9' })
    await flow.startOfficialMcp('team1', 'otto')
    await flow.startOfficialMcp('team1', 'otto')
    const [first, second] = calls.map(({ body }) => (body as { loopbackPort: number }).loopbackPort)

    await assert.rejects(get(first, '/callback?state=s9&code=c'))
    assert.equal(
      (await get(second, '/callback?state=s9&code=c')).location,
      `${NEXT}?state=s9&code=c`,
    )
    reply = () => {
      throw new Error('refused')
    }
    await assert.rejects(flow.startOfficialMcp('team1', 'otto'))
    await assert.rejects(
      get((calls[2].body as { loopbackPort: number }).loopbackPort, '/callback?state=s9'),
    )
  } finally {
    ;(LOOPBACK_IDS as Set<string>).delete('otto')
  }
})
