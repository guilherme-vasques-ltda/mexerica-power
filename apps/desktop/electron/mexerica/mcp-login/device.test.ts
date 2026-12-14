import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mock, test } from 'node:test'
import { inspect } from 'node:util'

import { generateDeviceKey } from '../../vault/crypto.ts'

import type { DeviceGrant, SealedGrant } from './device.ts'

const reports: string[] = []
const record = (...values: unknown[]) => reports.push(inspect(values, { depth: null }))

mock.module('../../analytics.ts', {
  namedExports: { captureMain: record, captureMainException: record },
})
const { createDeviceLogin } = await import('./device.ts')
const { endpoint, publicRequest } = await import('./provider.ts')

const origin = 'https://example.com'
const resource = `${origin}/tools`
const scope = 'catalog:read'
const binding = {
  userId: 'owner',
  teamId: 'team',
  deviceId: 'device',
  serverId: 'server',
  revision: 'v1',
  botId: 'bot',
  sessionId: 'chat',
  requestId: 'card',
  resource,
  issuer: origin,
  scopes: [scope],
}

function fixture(callback?: (url: URL) => Promise<void>) {
  const { privateKey } = generateDeviceKey()
  const calls: string[] = []
  let stored: SealedGrant | undefined
  let current = true
  let registration = { client_id: 'fixture', token_endpoint_auth_method: 'none' } as Record<
    string,
    unknown
  >
  let tokens: Record<string, unknown> = {
    access_token: randomBytes(24).toString('hex'),
    refresh_token: randomBytes(24).toString('hex'),
    token_type: 'Bearer',
    expires_in: 900,
    scope,
  }
  const device = createDeviceLogin({
    live: async () => current,
    trusted: async (asked) =>
      current && asked.userId === binding.userId && asked.deviceId === binding.deviceId
        ? privateKey
        : null,
    load: async () => stored,
    swap: async (old, next) => {
      if (stored !== old) return false
      stored = next

      return true
    },
    open: async (url) => {
      const auth = new URL(url)

      assert.equal(auth.searchParams.get('code_challenge_method'), 'S256')
      assert.equal(auth.searchParams.get('resource'), resource)
      const redirect = new URL(auth.searchParams.get('redirect_uri')!)

      redirect.searchParams.set('iss', origin)
      redirect.searchParams.set('state', auth.searchParams.get('state')!)
      if (callback) return callback(redirect)
      redirect.searchParams.set('code', 'fixture-code')
      assert.equal((await fetch(redirect)).status, 200)
    },
    request: async (url, body, _empty, auth) => {
      calls.push(url)
      if (url === resource && body && !(body instanceof URLSearchParams)) {
        const authorized = auth?.access === tokens.access_token

        assert.ok(authorized)
        if (body.method === 'initialize')
          return { jsonrpc: '2.0', id: 1, result: { protocolVersion: '2025-03-26' } }
        if (body.method === 'notifications/initialized') return {}
        if (body.method === 'tools/list')
          return { jsonrpc: '2.0', id: 2, result: { tools: [{ name: 'list' }] } }
        throw new Error('unexpected operation')
      }
      assert.equal(Boolean(auth), false)
      if (url === `${origin}/.well-known/oauth-protected-resource`)
        return {
          resource,
          authorization_servers: [origin],
          scopes_supported: [scope],
        }
      if (url === `${origin}/.well-known/oauth-authorization-server`)
        return {
          issuer: origin,
          authorization_endpoint: `${origin}/authorize`,
          registration_endpoint: `${origin}/register`,
          token_endpoint: `${origin}/token`,
          revocation_endpoint: `${origin}/revoke`,
          authorization_response_iss_parameter_supported: true,
          code_challenge_methods_supported: ['S256'],
          response_types_supported: ['code'],
          token_endpoint_auth_methods_supported: ['none'],
          grant_types_supported: ['authorization_code', 'refresh_token'],
        }
      if (url === `${origin}/register`) return registration
      if (url === `${origin}/token`) return tokens
      if (url === `${origin}/revoke`) return {}
      throw new Error('unexpected request')
    },
  })

  return {
    device,
    calls,
    stored: () => stored,
    lock: () => {
      current = false
    },
    patch: (p: Record<string, unknown>) => {
      tokens = { ...tokens, ...p }
    },
    register: (p: Record<string, unknown>) => {
      registration = { ...registration, ...p }
    },
    tokens: () => tokens,
  }
}

const challenge = (grant: DeviceGrant) => ({
  ...grant,
  executionId: 'run',
  nonce: randomBytes(32).toString('hex'),
  deadline: Date.now() + 10_000,
})

test('loopback codes never reach main logs, telemetry or reportable errors', async (t) => {
  const marker = randomBytes(24).toString('hex')
  const responses: string[] = []

  reports.length = 0
  for (const level of ['log', 'info', 'warn', 'error', 'debug', 'trace'] as const)
    t.mock.method(console, level, record)
  for (const failure of [false, true]) {
    const f = fixture(async (url) => {
      url.searchParams.set('code', marker)
      const reply = await fetch(url)

      responses.push(await reply.text())
      if (failure) throw new Error(url.href)
    })

    if (failure) {
      await assert.rejects(f.device.authorize(binding), (error: unknown) => {
        record(error)

        return error instanceof Error && error.message === 'MCP authorization failed'
      })
    } else await f.device.authorize(binding)
  }
  assert.equal(responses.length, 2)
  assert.equal(
    [...reports, ...responses].some((line) => line.includes(marker) || line.includes('code=')),
    false,
  )
})

test('the device discovers the canonical resource, binds an ephemeral callback and seals only the rotating credential', async () => {
  const f = fixture()
  const target = await f.device.discover(`${origin}/management`)

  assert.equal(target.resource, resource)
  const grant = await f.device.authorize(binding)

  assert.ok(f.stored())
  for (const key of ['refresh_token', 'access_token']) {
    assert.equal(JSON.stringify([grant, f.stored()]).includes(String(f.tokens()[key])), false)
  }
  const request = challenge(grant)
  let sends = 0

  await f.device.answer(request, async () => {
    sends++
  })
  await assert.rejects(
    f.device.answer(request, async () => {
      sends++
    }),
  )
  for (const change of [
    { serverId: 'other' },
    { fingerprint: 'changed' },
    { resource: `${origin}/other` },
    { botId: 'other' },
    { sessionId: 'other' },
    { teamId: 'other' },
  ]) {
    await assert.rejects(
      f.device.answer({ ...challenge(grant), ...change }, async () => {
        sends++
      }),
    )
  }
  f.lock()
  await assert.rejects(
    f.device.answer(challenge(grant), async () => {
      sends++
    }),
  )
  assert.equal(sends, 1)
})

test('rejects unbounded, excessive or ambiguous grants and confidential registration', async () => {
  for (const patch of [
    { expires_in: undefined },
    { expires_in: 901 },
    { expires_in: 0 },
    { scope: undefined },
    { scope: `${scope} publish` },
    { scope: `${scope} ${scope}` },
  ]) {
    const f = fixture()

    f.patch(patch)
    await assert.rejects(f.device.authorize(binding), /MCP authorization failed/)
    assert.equal(f.stored(), undefined)
  }
  for (const patch of [
    { client_secret: 'unexpected' },
    { token_endpoint_auth_method: 'client_secret_basic' },
  ]) {
    const f = fixture()

    f.register(patch)
    await assert.rejects(f.device.authorize(binding))
    assert.equal(f.calls.includes(`${origin}/token`), false)
  }
})

test('the public transport is disabled and an issuer cannot change the approved origin', async () => {
  await assert.rejects(publicRequest(resource))
  for (const input of [
    'https://other.example.com/mcp',
    `${origin}/mcp?private`,
    `${origin}/mcp#fragment`,
    'https://user@example.com/mcp',
  ]) {
    assert.throws(() => endpoint(input, origin))
  }
  const f = fixture()

  await assert.rejects(f.device.authorize({ ...binding, resource: `${origin}/management` }))
  await assert.rejects(f.device.authorize({ ...binding, scopes: ['blog:publish'] }))
  assert.equal(f.calls.includes(`${origin}/register`), false)
})

test('a rotated refresh credential cannot be reused, and rejection removes the sealed grant', async () => {
  const f = fixture()
  const first = f.tokens().refresh_token
  const grant = await f.device.authorize(binding)
  const send = () => f.device.answer(challenge(grant), () => Promise.resolve())

  await send()
  f.patch({ refresh_token: randomBytes(32).toString('hex') })
  await send()
  assert.equal(f.stored()?.revision, 2)
  f.patch({ refresh_token: first })
  await assert.rejects(send())
  assert.equal(f.stored(), undefined)
})

test('disconnect cuts off local access and asks the issuing provider to revoke', async () => {
  const f = fixture()
  const grant = await f.device.authorize(binding)

  assert.equal(await f.device.revoke(grant), true)
  assert.equal(f.calls.at(-1), `${origin}/revoke`)
  assert.equal(f.stored(), undefined)
  await assert.rejects(f.device.answer(challenge(grant), () => Promise.resolve()))
})
