import { afterAll, beforeEach, describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { OutboundBlockedError } from '@/lib/net/safe-outbound'

import { probeRemoteMcpServer } from './probe'

import type { McpHttpResponse, McpPost } from './remote-declaration'

const SECRET = 'Bearer probe-super-secret-token-991'
const allowPrivateHosts = config.byos.outbound.allowPrivateHosts

function jsonRpc(id: number, result: unknown, sessionId?: string): McpHttpResponse {
  return {
    status: 200,
    contentType: 'application/json',
    text: JSON.stringify({ jsonrpc: '2.0', id, result }),
    ...(sessionId ? { sessionId } : {}),
  }
}

beforeEach(() => {
  config.byos.outbound.allowPrivateHosts = false
})

afterAll(() => {
  config.byos.outbound.allowPrivateHosts = allowPrivateHosts
})

describe('probeRemoteMcpServer', () => {
  test('connects, negotiates session, paginates tools/list and returns sanitized tools', async () => {
    const calls: { url: string; headers: Record<string, string>; body: unknown }[] = []
    let tick = 1000
    const post: McpPost = (url, headers, body) => {
      calls.push({ url, headers, body })
      tick += 25
      const req = body as { id?: number; method: string; params?: { cursor?: string } }

      if (req.method === 'initialize') {
        return Promise.resolve(
          jsonRpc(
            req.id!,
            { protocolVersion: '2025-03-26', capabilities: { tools: {} } },
            'sess-abc',
          ),
        )
      }
      if (req.method === 'notifications/initialized') {
        return Promise.resolve({ status: 202, contentType: 'application/json', text: '' })
      }
      if (req.method === 'tools/list' && !req.params?.cursor) {
        return Promise.resolve({
          status: 200,
          contentType: 'text/event-stream',
          text: `event: message\ndata: ${JSON.stringify({
            jsonrpc: '2.0',
            id: req.id,
            result: {
              tools: [
                { name: 'list_issues', description: 'List   issues\nfrom  tracker' },
                { name: 'create_issue', description: 'x'.repeat(300) },
              ],
              nextCursor: 'page-2',
            },
          })}\n\n`,
        })
      }

      return Promise.resolve(
        jsonRpc(req.id!, {
          tools: [{ name: 'get_issue' }],
        }),
      )
    }

    const result = await probeRemoteMcpServer(
      {
        url: 'https://mcp.example.com/mcp',
        headers: [{ name: 'Authorization', value: SECRET }],
      },
      { post, now: () => tick },
    )

    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('expected ok')
    expect(result.status).toBe('ok')
    expect(result.latencyMs).toBe(100)
    expect(result.toolCount).toBe(3)
    expect(result.truncated).toBeUndefined()
    expect(result.tools).toEqual([
      { name: 'list_issues', description: 'List issues from tracker' },
      { name: 'create_issue', description: `${'x'.repeat(239)}…` },
      { name: 'get_issue' },
    ])
    expect(calls[0]?.headers.Authorization).toBe(SECRET)
    expect(calls[2]?.headers['mcp-session-id']).toBe('sess-abc')
    expect(JSON.stringify(result)).not.toContain(SECRET)
    expect(JSON.stringify(result)).not.toContain('sess-abc')
  })

  test('caps returned tool list at 200 and marks truncated while preserving total count', async () => {
    const manyTools = Array.from({ length: 205 }, (_, i) => ({ name: `tool_${String(i)}` }))
    const post: McpPost = (_url, _headers, body) => {
      const req = body as { id?: number; method: string }

      if (req.method === 'initialize')
        return Promise.resolve(jsonRpc(req.id!, { protocolVersion: '2025-03-26' }))
      if (req.method === 'notifications/initialized')
        return Promise.resolve({ status: 202, contentType: 'application/json', text: '' })

      return Promise.resolve(jsonRpc(req.id!, { tools: manyTools }))
    }

    const result = await probeRemoteMcpServer(
      { url: 'https://mcp.example.com/mcp', headers: [] },
      { post },
    )

    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('expected ok')
    expect(result.toolCount).toBe(205)
    expect(result.tools).toHaveLength(200)
    expect(result.truncated).toBe(true)
  })

  test.each([
    ['localhost', 'https://localhost/mcp'],
    ['private IP', 'https://127.0.0.1/mcp'],
    ['public http', 'http://mcp.example.com/mcp'],
    ['query string', 'https://mcp.example.com/mcp?token=abc'],
    ['embedded creds', 'https://user:pass@mcp.example.com/mcp'],
  ])('blocks %s before making any outbound call', async (_label, url) => {
    let called = false
    const result = await probeRemoteMcpServer(
      { url, headers: [{ name: 'Authorization', value: SECRET }] },
      {
        post: () => {
          called = true

          return Promise.resolve(jsonRpc(1, {}))
        },
      },
    )

    expect(called).toBe(false)
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error('expected failure')
    expect(result.status).toBe('blocked')
    expect(JSON.stringify(result)).not.toContain(SECRET)
  })

  test('maps 401 and 403 to auth_error without leaking upstream response body or secrets', async () => {
    for (const status of [401, 403] as const) {
      const result = await probeRemoteMcpServer(
        {
          url: 'https://mcp.example.com/mcp',
          headers: [{ name: 'Authorization', value: SECRET }],
        },
        {
          post: () =>
            Promise.resolve({
              status,
              contentType: 'text/plain',
              text: `Unauthorized for ${SECRET}`,
            }),
        },
      )

      expect(result.ok).toBe(false)
      if (result.ok) throw new Error('expected failure')
      expect(result.status).toBe('auth_error')
      expect(result.httpStatus).toBe(status)
      expect(result.error).toContain(`HTTP ${String(status)}`)
      expect(JSON.stringify(result)).not.toContain(SECRET)
    }
  })

  test('maps 405 legacy SSE and invalid JSON-RPC to protocol_error', async () => {
    const legacy = await probeRemoteMcpServer(
      { url: 'https://mcp.example.com/sse', headers: [] },
      {
        post: () =>
          Promise.resolve({ status: 405, contentType: 'text/plain', text: 'Method Not Allowed' }),
      },
    )

    expect(legacy).toMatchObject({ ok: false, status: 'protocol_error', httpStatus: 405 })
    if (!legacy.ok) expect(legacy.error).toContain('Streamable HTTP')

    const badJson = await probeRemoteMcpServer(
      { url: 'https://mcp.example.com/mcp', headers: [] },
      {
        post: () =>
          Promise.resolve({ status: 200, contentType: 'text/html', text: '<html>login</html>' }),
      },
    )

    expect(badJson).toMatchObject({ ok: false, status: 'protocol_error' })
  })

  test('maps redirects and DNS-resolved private IPs to blocked', async () => {
    const redirected = await probeRemoteMcpServer(
      { url: 'https://mcp.example.com/mcp', headers: [] },
      { post: () => Promise.resolve({ status: 307, contentType: 'text/plain', text: '' }) },
    )

    expect(redirected).toMatchObject({ ok: false, status: 'blocked', httpStatus: 307 })

    const rebinding = await probeRemoteMcpServer(
      { url: 'https://rebind.example.com/mcp', headers: [] },
      {
        post: () =>
          Promise.reject(
            new OutboundBlockedError(
              'Host rebind.example.com resolves to a private / loopback / reserved IP',
              400,
            ),
          ),
      },
    )

    expect(rebinding).toMatchObject({ ok: false, status: 'blocked' })
  })

  test('maps timeouts and network errors safely without leaking secrets', async () => {
    const timedOut = await probeRemoteMcpServer(
      { url: 'https://mcp.example.com/mcp', headers: [] },
      {
        timeoutMs: 40,
        post: () =>
          new Promise<McpHttpResponse>((resolve) => {
            setTimeout(() => {
              resolve(jsonRpc(1, {}))
            }, 5_000)
          }),
      },
    )

    expect(timedOut).toMatchObject({ ok: false, status: 'timeout' })

    const refused = await probeRemoteMcpServer(
      {
        url: 'https://mcp.example.com/mcp',
        headers: [{ name: 'Authorization', value: SECRET }],
      },
      {
        post: () =>
          Promise.reject(
            Object.assign(new Error(`connect failed with ${SECRET}`), { code: 'ECONNREFUSED' }),
          ),
      },
    )

    expect(refused).toMatchObject({ ok: false, status: 'unreachable' })
    if (!refused.ok) {
      expect(refused.error).toContain('ECONNREFUSED')
      expect(refused.error).not.toContain(SECRET)
    }
  })

  test('probes a real local Streamable HTTP MCP server end-to-end via pinnedFetch', async () => {
    config.byos.outbound.allowPrivateHosts = true
    const receivedAuth: (string | null)[] = []
    const server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      async fetch(req) {
        const url = new URL(req.url)

        if (url.pathname === '/redirect') {
          return new Response(null, { status: 302, headers: { location: '/mcp' } })
        }
        receivedAuth.push(req.headers.get('authorization'))
        const body = (await req.json()) as { id?: number; method: string }

        if (body.method === 'initialize') {
          return new Response(
            JSON.stringify({
              jsonrpc: '2.0',
              id: body.id,
              result: { protocolVersion: '2025-03-26', capabilities: { tools: {} } },
            }),
            { headers: { 'content-type': 'application/json', 'mcp-session-id': 'live-session' } },
          )
        }
        if (body.method === 'notifications/initialized') {
          return new Response(null, { status: 202 })
        }
        if (body.method === 'tools/list') {
          return new Response(
            JSON.stringify({
              jsonrpc: '2.0',
              id: body.id,
              result: {
                tools: [
                  { name: 'ping', description: 'Check server health' },
                  { name: 'search_docs', description: 'Search internal docs' },
                ],
              },
            }),
            { headers: { 'content-type': 'application/json' } },
          )
        }

        return new Response(null, { status: 400 })
      },
    })

    try {
      const ok = await probeRemoteMcpServer({
        url: `http://127.0.0.1:${String(server.port)}/mcp`,
        headers: [{ name: 'Authorization', value: SECRET }],
      })

      expect(ok.ok).toBe(true)
      if (ok.ok) {
        expect(ok.toolCount).toBe(2)
        expect(ok.tools).toEqual([
          { name: 'ping', description: 'Check server health' },
          { name: 'search_docs', description: 'Search internal docs' },
        ])
      }
      expect(receivedAuth).toContain(SECRET)

      const redir = await probeRemoteMcpServer({
        url: `http://127.0.0.1:${String(server.port)}/redirect`,
        headers: [],
      })

      expect(redir).toMatchObject({ ok: false, status: 'blocked', httpStatus: 302 })
    } finally {
      await server.stop(true)
    }
  })
})
