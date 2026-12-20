// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

import { Rejected } from './adapter'
import { createT3Adapter } from './mcp'
import { createMcpTransport, McpClient } from './mcp-transport'

import type { McpTransport } from './mcp-transport'

const endpoint = 'https://test.t3coderelay.com/mcp'
const target = { provider: 't3' as const, project: 'project-1', endpoint }
const token = 'mock-secret-token'
const reply = (id: number, result: unknown) => ({ jsonrpc: '2.0', id, result })
const success = { structuredContent: { threadId: 'thread-1', runId: 'run-1', status: 'running' } }

function server(toolResponse: (id: number) => Response) {
  let calls = 0
  const transport: McpTransport = async (_url, input) => {
    const request = JSON.parse(input.body) as { id: number; method: string }

    if (request.method === 'initialize')
      return Response.json(reply(request.id, { protocolVersion: '2025-03-26' }))
    if (request.method === 'notifications/initialized') return new Response(null, { status: 202 })
    calls++

    return toolResponse(request.id)
  }

  return { transport, calls: () => calls }
}

describe('MCP streamable HTTP', () => {
  test('accepts SSE JSON-RPC response and cancels open stream', async () => {
    let cancelled = false
    const h = server(
      (id) =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(
                new TextEncoder().encode(
                  `: keepalive\n\nevent: message\ndata: ${JSON.stringify(reply(id, success))}\n\n`,
                ),
              )
            },
            cancel() {
              cancelled = true
            },
          }),
          { headers: { 'Content-Type': 'text/event-stream' } },
        ),
    )
    const result = await createT3Adapter(h.transport).launch(target, token, 'fix', 'request-1')

    expect(result.id).toBe('thread-1')
    expect(cancelled).toBe(true)
  })
  test('accepts JSON embedded in text content', async () => {
    const h = server((id) =>
      Response.json(
        reply(id, { content: [{ type: 'text', text: JSON.stringify(success.structuredContent) }] }),
      ),
    )

    expect((await createT3Adapter(h.transport).launch(target, token, 'fix', 'request-1')).id).toBe(
      'thread-1',
    )
  })
  test.each([400, 401, 403, 404])(
    'explicit HTTP %d rejection permits a safe rejection',
    async (status) => {
      const h = server(() => new Response(token, { status }))

      const err = await createT3Adapter(h.transport)
        .launch(target, token, 'fix', 'request-1')
        .catch((e: unknown) => e)

      expect(err).toBeInstanceOf(Rejected)
      expect((err as Rejected).status).toBe(status)
      expect((err as Rejected).reauthorizationRequired).toBe(status === 401)
      if (status === 403) {
        expect((err as Rejected).reason).toBe('insufficient_scope')
      }
      expect((err as Error).message).not.toContain(token)
      expect(h.calls()).toBe(1)
    },
  )
  test('HTTP 403 with WWW-Authenticate insufficient_scope does not trigger credential reauthorization', async () => {
    const oauthUrl = 'https://provider.invalid/oauth/authorize?client_id=secret'
    const h = server(
      () =>
        new Response(JSON.stringify({ error: 'insufficient_scope', authorizationUrl: oauthUrl }), {
          status: 403,
          headers: {
            'Content-Type': 'application/json',
            'WWW-Authenticate': `Bearer error="insufficient_scope", scope="threads:write", resource_metadata="${oauthUrl}"`,
          },
        }),
    )

    const err = await createT3Adapter(h.transport)
      .launch(target, token, 'fix', 'request-1')
      .catch((e: unknown) => e)

    expect(err).toBeInstanceOf(Rejected)
    expect((err as Rejected).status).toBe(403)
    expect((err as Rejected).reauthorizationRequired).toBe(false)
    expect((err as Rejected).reason).toBe('insufficient_scope')
    expect((err as Error).message).not.toContain(oauthUrl)
  })
  test('HTTP 403 with WWW-Authenticate invalid_token flags credential reauthorization without leaking header', async () => {
    const oauthUrl = 'https://provider.invalid/oauth/authorize?client_id=secret'
    const h = server(
      () =>
        new Response('forbidden', {
          status: 403,
          headers: {
            'WWW-Authenticate': `Bearer error="invalid_token", resource_metadata="${oauthUrl}"`,
          },
        }),
    )

    const err = await createT3Adapter(h.transport)
      .launch(target, token, 'fix', 'request-1')
      .catch((e: unknown) => e)

    expect(err).toBeInstanceOf(Rejected)
    expect((err as Rejected).status).toBe(403)
    expect((err as Rejected).reauthorizationRequired).toBe(true)
    expect((err as Rejected).reason).toBe('credential_rejected')
    expect((err as Error).message).not.toContain(oauthUrl)
  })
  test.each([
    { label: 'invalid_token', body: { error: 'invalid_token' } },
    { label: 'invalid_grant', body: { error: 'invalid_grant' } },
    {
      label: 'invalid_request with token revocation description',
      body: { error: 'invalid_request', error_description: 'The access token has expired.' },
    },
  ])(
    'HTTP 400 with OAuth error $label flags reauthorization without leaking body or authorizationUrl',
    async ({ body }) => {
      const oauthUrl = 'https://provider.invalid/oauth/authorize?client_id=secret'
      const h = server(
        () =>
          new Response(JSON.stringify({ ...body, authorizationUrl: oauthUrl, token }), {
            status: 400,
            headers: { 'Content-Type': 'application/json' },
          }),
      )

      const err = await createT3Adapter(h.transport)
        .launch(target, token, 'fix', 'request-1')
        .catch((e: unknown) => e)

      expect(err).toBeInstanceOf(Rejected)
      expect((err as Rejected).status).toBe(400)
      expect((err as Rejected).reauthorizationRequired).toBe(true)
      expect((err as Rejected).reason).toBe('credential_rejected')
      expect((err as Error).message).not.toContain(token)
      expect((err as Error).message).not.toContain(oauthUrl)
    },
  )
  test('HTTP 400 with WWW-Authenticate invalid_token flags reauthorization without leaking header', async () => {
    const oauthUrl = 'https://provider.invalid/oauth/authorize?secret=1'
    const h = server(
      () =>
        new Response('denied', {
          status: 400,
          headers: {
            'WWW-Authenticate': `Bearer error="invalid_token", resource_metadata="${oauthUrl}"`,
          },
        }),
    )

    const err = await createT3Adapter(h.transport)
      .launch(target, token, 'fix', 'request-1')
      .catch((e: unknown) => e)

    expect(err).toBeInstanceOf(Rejected)
    expect((err as Rejected).reauthorizationRequired).toBe(true)
    expect((err as Error).message).not.toContain(oauthUrl)
  })
  test.each([
    { label: 'invalid_client', body: { error: 'invalid_client' } },
    { label: 'bare invalid_request', body: { error: 'invalid_request' } },
    {
      label: 'invalid_request with malformed parameter',
      body: { error: 'invalid_request', error_description: 'Missing required parameter' },
    },
  ])('HTTP 400 with $label does not flag user reauthorization', async ({ body }) => {
    const h = server(
      () =>
        new Response(JSON.stringify(body), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        }),
    )

    const err = await createT3Adapter(h.transport)
      .launch(target, token, 'fix', 'request-1')
      .catch((e: unknown) => e)

    expect(err).toBeInstanceOf(Rejected)
    expect((err as Rejected).reauthorizationRequired).toBe(false)
  })
  test.each([301, 302, 307, 308, 429, 500, 503])(
    'HTTP %d remains unknown and never follows redirects/retries',
    async (status) => {
      const h = server(
        () => new Response(token, { status, headers: { Location: 'http://127.0.0.1/steal' } }),
      )
      const result = await createT3Adapter(h.transport).launch(target, token, 'fix', 'request-1')

      expect(result.status).toBe('unknown')
      expect(result.summary).not.toContain(token)
      expect(h.calls()).toBe(1)
    },
  )
  test.each([
    (_id: number) => Response.json(reply(999, success)),
    (id: number) =>
      Response.json(reply(id, { isError: true, content: [{ type: 'text', text: token }] })),
    (id: number) => Response.json({ jsonrpc: '2.0', id, error: { code: -32603, message: token } }),
    (_id: number) => new Response('{invalid JSON'),
    (_id: number) => new Response('x'.repeat(1024 * 1024 + 1)),
  ])('invalid responses remain unknown with safe messages', async (response) => {
    const h = server(response)
    const result = await createT3Adapter(h.transport).launch(target, token, 'fix', 'request-1')

    expect(result.status).toBe('unknown')
    expect(result.summary).not.toContain(token)
    expect(h.calls()).toBe(1)
  })
  test('unsupported protocol fails before tool dispatch', async () => {
    let count = 0
    const transport: McpTransport = async () => {
      count++

      return Response.json(reply(1, { protocolVersion: '2099-01-01' }))
    }

    await expect(
      createT3Adapter(transport).launch(target, token, 'fix', 'request-1'),
    ).rejects.toThrow(Rejected)
    expect(count).toBe(1)
  })
  test('never returns initialization errors containing credentials', async () => {
    const transport: McpTransport = async () => {
      throw new Error(token)
    }

    await expect(new McpClient(endpoint, token, transport).initialize()).rejects.toThrow(
      'MCP request failed; outcome may be unknown',
    )
  })
})

describe('strict DNS guard', () => {
  test.each([
    '127.0.0.1',
    '10.0.0.1',
    '169.254.169.254',
    '192.168.1.1',
    '100.64.0.1',
    '::1',
    'fe80::1',
    '::ffff:127.0.0.1',
  ])('blocks %s before connection', async (address) => {
    const transport = createMcpTransport(async () => [
      { address, family: address.includes(':') ? 6 : 4 },
    ])

    await expect(
      transport(endpoint, {
        headers: new Headers(),
        body: '{}',
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow(Rejected)
  })
  test('rejects mixed public/private DNS answers', async () => {
    const transport = createMcpTransport(async () => [
      { address: '93.184.216.34', family: 4 },
      { address: '10.0.0.1', family: 4 },
    ])

    await expect(
      transport(endpoint, {
        headers: new Headers(),
        body: '{}',
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow(Rejected)
  })
  test('rejects empty resolution', async () => {
    const transport = createMcpTransport(async () => [])

    await expect(
      transport(endpoint, {
        headers: new Headers(),
        body: '{}',
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow(Rejected)
  })
  test('aborted DNS never reaches transport', async () => {
    const controller = new AbortController()

    controller.abort()
    const transport = createMcpTransport(async () => [{ address: '93.184.216.34', family: 4 }])

    await expect(
      transport(endpoint, { headers: new Headers(), body: '{}', signal: controller.signal }),
    ).rejects.toThrow()
  })
})
