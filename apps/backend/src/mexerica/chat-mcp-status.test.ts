import { expect, mock, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { chatMcpStatusModule, retestChatMcp } from './chat-mcp-status'
import type { ConnectionPolicy } from './connection-policy'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { TeamMcpServer } from '@/lib/mcp/team-servers'

const ctx: PreviewToolContext = {
  userId: 'owner',
  teamId: 'team',
  sessionId: 'bot',
  locale: 'pt-BR',
  turnOrigin: 'user',
  turnKey: 'turn',
}
const server: TeamMcpServer = {
  _id: new ObjectId(),
  name: 'example-tools',
  url: 'https://example.com/mcp',
  headers: [],
  createdBy: 'owner',
  teamId: 'team',
  createdAt: new Date(),
  updatedAt: new Date(),
}

function fixture(status = 200) {
  const post = mock(async (_url: string, _headers: Record<string, string>, body: unknown) => {
    const { id } = body as { id: number }
    const result =
      id === 1
        ? { protocolVersion: '2025-03-26', instructions: 'private-marker' }
        : { tools: [{ name: 'private-marker' }] }

    return {
      status,
      contentType: 'application/json',
      text: JSON.stringify({ jsonrpc: '2.0', id, result }),
    }
  })
  const deps = {
    allowed: mock(async () => true),
    servers: mock(async () => [server]),
    access: mock(async (): Promise<'selected' | 'not_selected' | 'denied'> => 'selected'),
    policy: mock((): Promise<ConnectionPolicy | null> =>
      Promise.resolve({ mode: 'selected', effects: ['read'], revision: 1 }),
    ),
    post,
  }
  const check = (query: string, context = ctx) =>
    chatMcpStatusModule(deps).handlers(context).check_mcp_connection!({
      query,
      label: 'Verificar acesso',
    })

  return { ...deps, check }
}

test('resolves a registered MCP by name or exact URL and verifies without running a tool', async () => {
  for (const query of ['Example Tools', 'ExampleTools', server.url]) {
    const f = fixture()
    const result = await f.check(query)

    expect(result.structuredContent).toMatchObject({ status: 'available', name: server.name })
    expect(JSON.stringify(result)).not.toContain('private-marker')
    expect(f.post.mock.calls.map(([, , body]) => (body as { method: string }).method)).toEqual([
      'initialize',
      'notifications/initialized',
      'tools/list',
    ])
  }
})

test('the card grants only reading for discovery, never implicit execution', async () => {
  const f = fixture()

  f.policy.mockResolvedValueOnce(null)
  expect((await f.check(server.name)).structuredContent).toMatchObject({ status: 'denied' })
  f.policy.mockResolvedValueOnce({ mode: 'selected', effects: ['edit'], revision: 2 })
  expect((await f.check(server.name)).structuredContent).toMatchObject({ status: 'denied' })
  expect(f.post).not.toHaveBeenCalled()
  expect((await f.check(server.name)).structuredContent).toMatchObject({ status: 'available' })
  expect(f.policy).toHaveBeenCalledWith({
    teamId: ctx.teamId,
    botId: ctx.sessionId,
    connection: `mcp:${server._id.toHexString()}`,
  })
  expect(f.post.mock.calls.map(([, , body]) => (body as { method: string }).method)).toEqual([
    'initialize',
    'notifications/initialized',
    'tools/list',
  ])
})

test('a challenge is not a selection error, and provider denials never claim success', async () => {
  for (const [http, status] of [
    [401, 'authorization_required'],
    [403, 'provider_denied'],
    [502, 'unavailable'],
  ] as const) {
    const f = fixture(http)

    expect((await f.check(server.name)).structuredContent).toMatchObject({ status })
    expect(f.post).toHaveBeenCalledTimes(1)
  }
})

test('returns only a localized connector diagnosis for upstream HTTP failures', async () => {
  for (const [httpStatus, category, retryable] of [
    [401, 'auth_expired', false],
    [403, 'forbidden', false],
    [429, 'rate_limited', true],
    [503, 'unreachable', true],
  ] as const) {
    const f = fixture(httpStatus)
    const result = await f.check(server.name)

    expect(result.structuredContent).toMatchObject({
      connectorDiagnostic: {
        version: 1,
        provider: 'mcp',
        appName: server.name,
        connectionId: server._id.toHexString(),
        httpStatus,
        category,
        retryable,
        reconnectable: false,
        userMessage: expect.stringMatching(/[áãçéíóú]/u),
        probeAt: expect.any(String),
      },
    })
    expect(JSON.stringify(result)).not.toContain(server.url)
    expect(JSON.stringify(result)).not.toContain('private-marker')
  }
})

test('reports a timeout without inventing an upstream status or exposing the error', async () => {
  const f = fixture()

  f.post.mockRejectedValueOnce(new DOMException('private-marker', 'TimeoutError'))
  const result = await f.check(server.name)

  expect(result.structuredContent).toMatchObject({
    status: 'unavailable',
    connectorDiagnostic: { category: 'unreachable', retryable: true },
  })
  expect(JSON.stringify(result)).not.toContain('httpStatus')
  expect(JSON.stringify(result)).not.toContain('private-marker')
})

test('does not select, guess a destination, or probe outside the approved scope', async () => {
  const f = fixture()

  for (const context of [
    { ...ctx, conversationOwnerUserId: 'other' },
    { ...ctx, turnOrigin: 'trigger' as const },
    { ...ctx, turnKey: undefined },
  ]) {
    expect((await f.check(server.name, context)).isError).toBe(true)
  }
  expect(f.servers).not.toHaveBeenCalled()
  expect((await f.check('https://example.com/login')).structuredContent).toMatchObject({
    status: 'not_registered',
  })
  f.servers.mockResolvedValueOnce([server, { ...server, _id: new ObjectId() }])
  expect((await f.check(server.url)).structuredContent).toMatchObject({ status: 'ambiguous' })
  f.servers.mockResolvedValueOnce([{ ...server, teamId: 'another-team' }])
  expect((await f.check(server.name)).structuredContent).toMatchObject({ status: 'not_registered' })
  for (const status of ['not_selected', 'denied'] as const) {
    f.access.mockResolvedValueOnce(status)
    expect((await f.check(server.name)).structuredContent).toMatchObject({ status })
  }
  f.allowed.mockResolvedValueOnce(false)
  expect((await f.check(server.name)).isError).toBe(true)
  expect(f.post).not.toHaveBeenCalled()
})

test('a revocation during negotiation stops the next request', async () => {
  const f = fixture()

  f.access
    .mockResolvedValueOnce('selected')
    .mockResolvedValueOnce('selected')
    .mockResolvedValue('denied')
  expect((await f.check(server.name)).structuredContent).toMatchObject({ status: 'denied' })
  expect(f.post).toHaveBeenCalledTimes(1)
})

test('a user retest only resolves the registered id and rechecks the conversation grants', async () => {
  const f = fixture()

  expect(await retestChatMcp(ctx, server.url, f)).toEqual({ status: 'not_registered' })
  expect(f.post).not.toHaveBeenCalled()
  f.access.mockResolvedValueOnce('not_selected')
  expect(await retestChatMcp(ctx, server._id.toHexString(), f)).toMatchObject({
    status: 'not_selected',
  })
  expect(f.post).not.toHaveBeenCalled()
  expect(await retestChatMcp(ctx, server._id.toHexString(), f)).toMatchObject({
    status: 'available',
  })
  expect(f.post.mock.calls.map(([, , body]) => (body as { method: string }).method)).toEqual([
    'initialize',
    'notifications/initialized',
    'tools/list',
  ])
})
