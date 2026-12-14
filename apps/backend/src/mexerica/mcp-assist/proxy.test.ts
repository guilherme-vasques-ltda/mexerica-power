import { randomBytes, randomUUID } from 'node:crypto'

import { expect, mock, test } from 'bun:test'

import { assistedCall, toolFingerprint } from './proxy'

import type { Challenge, Grant, Use } from './proxy'

const resource = 'https://example.com/mcp'
const tools = [{ name: 'list', inputSchema: { type: 'object' } }]
const grant: Grant = {
  id: randomUUID(),
  serverId: 'server',
  revision: 'one',
  teamId: 'team',
  userId: 'owner',
  deviceId: 'device',
  sessionId: 'bot',
  botId: 'bot',
  requestId: 'card',
  resource,
  issuer: 'https://example.com',
  scopes: ['catalog:read'],
  fingerprint: toolFingerprint(tools),
}
const use: Use = { ...grant, executionId: 'turn', signal: new AbortController().signal }
const call = {
  jsonrpc: '2.0',
  id: 1,
  method: 'tools/call',
  params: { name: 'list', arguments: {} },
}

function fixture() {
  const access = randomBytes(32).toString('hex')
  const deps = {
    classify: mock(() => Promise.resolve({ verified: true, effects: ['read'] as ['read'] })),
    active: mock(async () => true),
    confirm: mock(async () => true),
    challenge: mock(async (ch: Challenge) => ({
      nonce: ch.nonce,
      access,
      expiresAt: Date.now() + 60_000,
    })),
    fetch: mock(
      async (
        url: string,
        init?: {
          body?: string | Uint8Array | null
          headers?: NonNullable<ConstructorParameters<typeof Headers>[0]>
        },
      ) => {
        expect(url).toBe(resource)
        const authenticated = new Headers(init?.headers).get('authorization') === `Bearer ${access}`

        expect(authenticated).toBe(true)
        const req = JSON.parse(String(init?.body))

        return Response.json({
          jsonrpc: '2.0',
          id: req.id,
          result:
            req.method === 'initialize'
              ? { protocolVersion: '2025-03-26' }
              : req.method === 'tools/list'
                ? { tools }
                : { content: [] },
        })
      },
    ),
  }

  return {
    ...deps,
    access,
    run: (args = use) => assistedCall(args, grant, JSON.stringify(call), deps),
  }
}

test('off by default and no fallback when the device, selection or approval is gone', async () => {
  const f = fixture()

  await expect(assistedCall(use, grant, JSON.stringify(call))).rejects.toThrow()
  for (const change of [
    { botId: 'another' },
    { resource: `${resource}/moved` },
    { revision: 'two' },
    { userId: 'other' },
    { teamId: 'other' },
    { sessionId: 'other' },
  ]) {
    await expect(f.run({ ...use, ...change })).rejects.toThrow()
  }
  f.active.mockResolvedValueOnce(false)
  await expect(f.run()).rejects.toThrow()
  f.confirm.mockResolvedValueOnce(false)
  await expect(f.run()).rejects.toThrow()
  expect(f.fetch).not.toHaveBeenCalled()
  expect(f.challenge).not.toHaveBeenCalled()
})

test('a single challenge authorizes only one execution and one confirmed action', async () => {
  const f = fixture()
  const response = await f.run()

  expect(f.challenge).toHaveBeenCalledTimes(1)
  expect(f.confirm).toHaveBeenCalledTimes(1)
  expect(f.fetch.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).method)).toEqual([
    'initialize',
    'notifications/initialized',
    'tools/list',
    'tools/call',
  ])
  expect(JSON.stringify(response)).not.toContain(f.access)
})

test('a write, an unknown action and an unverified read never reach the device', async () => {
  for (const action of [
    { verified: true, effects: ['edit'] as ['edit'] },
    { verified: true, effects: null },
    { verified: false, effects: ['read'] as ['read'] },
  ]) {
    const f = fixture()

    await expect(
      assistedCall(use, grant, JSON.stringify(call), {
        ...f,
        classify: () => Promise.resolve(action),
      }),
    ).rejects.toThrow()
    expect(f.challenge).not.toHaveBeenCalled()
    expect(f.fetch).not.toHaveBeenCalled()
  }
})

test('stale replies, excessive lifetimes and mid-call revocation cannot dispatch', async () => {
  for (const bad of [
    { nonce: 'replayed' },
    { expiresAt: Date.now() + 1_800_000 },
    { expiresAt: NaN },
  ]) {
    const f = fixture()

    f.challenge.mockImplementationOnce(async (ch) => ({
      nonce: ch.nonce,
      expiresAt: Date.now() + 120_000,
      access: f.access,
      ...bad,
    }))
    await expect(f.run()).rejects.toThrow()
    expect(f.fetch).not.toHaveBeenCalled()
  }
  const f = fixture()

  f.active.mockResolvedValueOnce(true).mockResolvedValue(false)
  await expect(f.run()).rejects.toThrow()
  expect(f.fetch).not.toHaveBeenCalled()
})

test('changed tools, redirects and provider output containing authorization data are not forwarded', async () => {
  const redirect = fixture()

  redirect.fetch.mockResolvedValueOnce(new Response(null, { status: 302 }))
  await expect(redirect.run()).rejects.toThrow()
  expect(redirect.fetch).toHaveBeenCalledTimes(1)
  const changed = fixture()

  changed.fetch
    .mockResolvedValueOnce(
      Response.json({ jsonrpc: '2.0', id: 1, result: { protocolVersion: '2025-03-26' } }),
    )
    .mockResolvedValueOnce(new Response(null, { status: 202 }))
    .mockResolvedValueOnce(Response.json({ jsonrpc: '2.0', id: 2, result: { tools: [] } }))
  await expect(changed.run()).rejects.toThrow()
  expect(changed.fetch).toHaveBeenCalledTimes(3)
  const f = fixture()

  f.fetch
    .mockResolvedValueOnce(
      Response.json({ jsonrpc: '2.0', id: 1, result: { protocolVersion: '2025-03-26' } }),
    )
    .mockResolvedValueOnce(new Response(null, { status: 202 }))
    .mockResolvedValueOnce(Response.json({ jsonrpc: '2.0', id: 2, result: { tools } }))
    .mockResolvedValueOnce(
      Response.json({ jsonrpc: '2.0', id: 1, result: { content: [f.access] } }),
    )
  await expect(f.run()).rejects.toThrow()
  expect(f.fetch).toHaveBeenCalledTimes(4)
})
