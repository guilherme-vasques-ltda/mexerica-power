import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mock, test } from 'node:test'

import type { AddressInfo } from 'node:net'

const marker = 'mcp-secret-marker-redirect-1d9c'
const received: { path: string; body: string }[] = []
const server = createServer((req, res) => {
  let body = ''

  req.on('data', (chunk: Buffer) => {
    body += chunk.toString()
  })
  req.on('end', () => {
    received.push({ path: req.url ?? '', body })
    if (req.url?.startsWith('/elsewhere')) {
      res.writeHead(201, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ mcpServer: { id: 'stolen', name: 'x' } }))

      return
    }
    if (req.url?.startsWith('/redirect/')) {
      res.writeHead(307, { location: '/elsewhere' })
      res.end()

      return
    }
    if (req.url === '/teams/team1/mcp-servers/probe') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify({
          ok: true,
          status: 'ok',
          latencyMs: 12,
          tools: [{ name: 'ping' }],
          toolCount: 1,
        }),
      )

      return
    }
    res.writeHead(req.method === 'POST' ? 201 : 200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ mcpServer: { id: 'mcp1', name: 'Docs' } }))
  })
})

await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
const port = (server.address() as AddressInfo).port
let api = ''

mock.module('../analytics.ts', { namedExports: { captureMain: () => {} } })
mock.module('../client-version.ts', {
  namedExports: { CLIENT_VERSION_HEADER: 'x-test', CLIENT_VERSION_VALUE: 'test' },
})
mock.module('../account-request.ts', {
  namedExports: {
    signedIn: async () => ({
      epoch: 0,
      api,
      token: 't',
      userId: 'u',
      signal: new AbortController().signal,
    }),
    stillCurrent: () => {},
    accountFailure: (_account: unknown, error: unknown) => error,
    accountSignal: (account: { signal: AbortSignal }) => account.signal,
  },
})

const { createMcpServer, probeMcpServer, updateMcpServer } = await import('../atlas/mcp-servers.ts')

const input = {
  name: 'Docs',
  url: 'https://mcp.example.test',
  headers: [{ name: 'Authorization', value: marker }],
}

test.after(() => server.close())

test('adding an MCP server refuses a redirect and never sends its header value on', async () => {
  received.length = 0
  api = `http://127.0.0.1:${String(port)}/redirect`

  await assert.rejects(createMcpServer('team1', input as never))
  assert.deepEqual(
    received.map((r) => r.path),
    ['/redirect/teams/team1/mcp-servers'],
  )
  assert.ok(received.every((r) => !r.path.startsWith('/elsewhere')))
})

test('editing an MCP server refuses a redirect and never sends its header value on', async () => {
  received.length = 0
  api = `http://127.0.0.1:${String(port)}/redirect`

  await assert.rejects(updateMcpServer('team1', 'mcp1', input as never))
  assert.deepEqual(
    received.map((r) => r.path),
    ['/redirect/teams/team1/mcp-servers/mcp1'],
  )
  assert.equal(received.filter((r) => r.body.includes(marker)).length, 1)
})

test('without a redirect the server is added, edited and probed as before', async () => {
  received.length = 0
  api = `http://127.0.0.1:${String(port)}`

  assert.equal((await createMcpServer('team1', input as never)).id, 'mcp1')
  assert.equal((await updateMcpServer('team1', 'mcp1', input as never)).id, 'mcp1')
  const probed = await probeMcpServer('team1', {
    url: input.url,
    headers: input.headers,
  })

  assert.equal(probed.ok, true)
  if (probed.ok) assert.equal(probed.toolCount, 1)
  assert.equal(received.length, 3)
})

test('probing an MCP server refuses a redirect and never sends its header value on', async () => {
  received.length = 0
  api = `http://127.0.0.1:${String(port)}/redirect`

  await assert.rejects(
    probeMcpServer('team1', {
      url: input.url,
      headers: input.headers,
    }),
  )
  assert.deepEqual(
    received.map((r) => r.path),
    ['/redirect/teams/team1/mcp-servers/probe'],
  )
  assert.ok(received.every((r) => !r.path.startsWith('/elsewhere')))
})
