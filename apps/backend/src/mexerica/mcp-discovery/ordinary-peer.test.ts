import { expect, test } from 'bun:test'

import { createOrdinaryPeer } from './ordinary-peer'

const declaration = { name: 'lookup', description: 'Find records', inputSchema: { type: 'object' } }

test('checks the tool again and invokes exactly once on the same remote session and version', async () => {
  let revision = declaration
  const requests: { method: string; session: string | null; version: string | null }[] = []
  const peer = createOrdinaryPeer(async (payload, headers) => {
    requests.push({
      method: payload.method,
      session: headers.get('mcp-session-id'),
      version: headers.get('mcp-protocol-version'),
    })
    if (!('id' in payload)) return new Response(null, { status: 202 })
    const result =
      payload.method === 'initialize'
        ? { protocolVersion: '2025-06-18' }
        : payload.method === 'tools/list'
          ? { tools: [revision] }
          : { content: [{ type: 'text', text: 'fixture' }] }

    return Response.json(
      { jsonrpc: '2.0', id: payload.id, result },
      {
        headers: { 'mcp-session-id': 'fixture-private-session' },
      },
    )
  })

  expect(await peer.listTool('lookup')).toEqual(declaration)
  revision = { ...declaration, description: 'changed description' }
  expect(await peer.listTool('lookup')).toEqual(revision)
  expect(await peer.call('lookup', '{"query":"manual"}', () => Promise.resolve(true))).toEqual({
    content: [{ type: 'text', text: 'fixture' }],
  })
  await expect(peer.call('lookup', '{}', () => Promise.resolve(true))).rejects.toThrow()
  expect(requests.map(({ method }) => method)).toEqual([
    'initialize',
    'notifications/initialized',
    'tools/list',
    'tools/list',
    'tools/call',
  ])
  expect(
    requests
      .slice(1)
      .every(
        ({ session, version }) => session === 'fixture-private-session' && version === '2025-06-18',
      ),
  ).toBe(true)
})

test('an upstream challenge only fails the ordinary session without retry or fallback', async () => {
  const steps: string[] = []
  const peer = createOrdinaryPeer((payload) => {
    steps.push(payload.method)

    return Promise.resolve(
      new Response('provider only', {
        status: 401,
        headers: { 'WWW-Authenticate': 'Bearer private-auth-endpoint' },
      }),
    )
  })

  await expect(peer.listTool('lookup')).rejects.toThrow('Remote MCP request failed')
  expect(steps).toEqual(['initialize'])
})
