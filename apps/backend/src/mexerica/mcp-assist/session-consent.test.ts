import { createHash, generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto'

import { isoCBOR } from '@simplewebauthn/server/helpers'
import { expect, test } from 'bun:test'

import { consentTrial } from '../../../fixtures/mexerica/mcp-login/consent'

import { toolFingerprint } from './proxy'
import { pageProfile } from './read.fixture'

import type { AuthenticationResponseJSON } from '@simplewebauthn/server'

const origin = 'https://app.example.test'
const rpID = 'app.example.test'
const fingerprint = toolFingerprint([{ name: 'list' }])
const profile = pageProfile(fingerprint)
const grant = {
  id: randomUUID(),
  userId: 'owner',
  teamId: 'team',
  serverId: 'server',
  deviceId: 'device',
  botId: 'bot',
  sessionId: 'bot',
  requestId: 'card',
  revision: 'one',
  resource: profile.resource,
  issuer: profile.issuer,
  scopes: profile.scopes,
  profile: profile.profile,
  fingerprint,
}

function authenticator() {
  const pair = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const jwk = pair.publicKey.export({ format: 'jwk' })
  const publicKey = isoCBOR.encode(
    new Map<number, number | Uint8Array>([
      [1, 2],
      [3, -7],
      [-1, 1],
      [-2, Buffer.from(jwk.x ?? '', 'base64url')],
      [-3, Buffer.from(jwk.y ?? '', 'base64url')],
    ]),
  )
  const id = randomBytes(16).toString('base64url')
  const assertion = (
    challenge: string,
    options: { flags?: number; origin?: string; rpID?: string } = {},
  ): AuthenticationResponseJSON => {
    const authData = Buffer.concat([
      createHash('sha256')
        .update(options.rpID ?? rpID)
        .digest(),
      Buffer.from([options.flags ?? 5, 0, 0, 0, 1]),
    ])
    const clientData = Buffer.from(
      JSON.stringify({
        type: 'webauthn.get',
        origin: options.origin ?? origin,
        challenge,
        crossOrigin: false,
      }),
    )
    const signature = sign(
      'sha256',
      Buffer.concat([authData, createHash('sha256').update(clientData).digest()]),
      pair.privateKey,
    )

    return {
      id,
      rawId: id,
      type: 'public-key',
      authenticatorAttachment: 'platform',
      clientExtensionResults: {},
      response: {
        clientDataJSON: clientData.toString('base64url'),
        authenticatorData: authData.toString('base64url'),
        signature: signature.toString('base64url'),
      },
    }
  }

  return { credential: { id, publicKey, counter: 0 }, assertion }
}

function fixture() {
  const key = authenticator()
  const lifetime = new AbortController()
  let now = 1000
  const current = {
    grant: structuredClone(grant),
    appSession: 'session',
    installation: 'installation',
    replica: 'first',
    executionId: 'turn',
    keyFingerprint: 'a'.repeat(64),
    source: 'app',
  }
  const trial = consentTrial({
    current: () => current,
    now: () => now,
    signal: lifetime.signal,
    credential: key.credential,
    profile,
    origin,
    rpID,
  })
  const approved = () => trial.open(key.assertion(trial.challenge))
  const body = (id: number) =>
    JSON.stringify({
      jsonrpc: '2.0',
      id,
      method: 'tools/call',
      params: { name: 'list', arguments: { limit: 10, order: 'asc' } },
    })
  const hash = (id: number) =>
    toolFingerprint([
      'mcp-read-v1',
      grant.id,
      grant.profile,
      grant.revision,
      grant.fingerprint,
      grant.userId,
      grant.teamId,
      grant.deviceId,
      grant.botId,
      grant.sessionId,
      grant.requestId,
      grant.resource,
      grant.issuer,
      grant.scopes,
      current.executionId,
      body(id),
    ])
  const use = (id: number) => trial.consume(body(id), hash(id))

  return {
    key,
    trial,
    approved,
    current,
    lifetime,
    body,
    hash,
    use,
    advance: (ms: number) => {
      now += ms
    },
  }
}

test('only a fresh verified platform assertion opens this envelope', async () => {
  for (const options of [
    { flags: 1 },
    { flags: 0 },
    { flags: 13 },
    { origin: 'https://other.example.test' },
    { rpID: 'other.example.test' },
  ]) {
    const f = fixture()

    expect(await f.trial.open(f.key.assertion(f.trial.challenge, options))).toBe(false)
    expect(await f.approved()).toBe(false)
    expect(f.use(1)).toBe(false)
  }
  const f = fixture()

  expect(await f.trial.open(authenticator().assertion(f.trial.challenge))).toBe(false)
  const other = fixture()

  expect(await other.trial.open(other.key.assertion(f.trial.challenge))).toBe(false)
  const runtime = fixture()

  runtime.current.source = 'runtime'
  expect(await runtime.approved()).toBe(false)
  const late = fixture()

  late.advance(60_000)
  expect(await late.approved()).toBe(false)
  const changed = fixture()
  const response = changed.key.assertion(changed.trial.challenge)

  changed.current.installation = 'another'
  expect(await changed.trial.open(response)).toBe(false)
  const tampered = fixture()
  const invalid = tampered.key.assertion(tampered.trial.challenge)

  invalid.response.signature = randomBytes(64).toString('base64url')
  expect(await tampered.trial.open(invalid)).toBe(false)
})

test('one gesture grants at most twenty unique exact reads, with no extension on use', async () => {
  const f = fixture()

  expect(f.use(1)).toBe(false)
  expect(await f.approved()).toBe(true)
  expect(await f.approved()).toBe(false)
  expect(f.use(1)).toBe(true)
  expect(f.use(1)).toBe(false)
  const results = await Promise.all(
    Array.from({ length: 30 }, (_, i) => Promise.resolve().then(() => f.use(i + 2))),
  )

  expect(results.filter(Boolean)).toHaveLength(19)
  expect(f.use(99)).toBe(false)
  const expires = fixture()

  expect(await expires.approved()).toBe(true)
  expires.advance(899999)
  expect(expires.use(1)).toBe(true)
  expires.advance(1)
  expect(expires.use(2)).toBe(false)
})

test('a changed context closes the grant, even if restored; no wrong body or write can pass', async () => {
  for (const key of [
    'userId',
    'teamId',
    'serverId',
    'deviceId',
    'botId',
    'sessionId',
    'requestId',
    'revision',
    'resource',
    'issuer',
    'profile',
    'fingerprint',
  ] as const) {
    const f = fixture()

    expect(await f.approved()).toBe(true)
    const before = f.current.grant[key]

    f.current.grant[key] = 'other'
    expect(f.use(1)).toBe(false)
    f.current.grant[key] = before
    expect(f.use(2)).toBe(false)
  }
  for (const key of [
    'appSession',
    'installation',
    'replica',
    'executionId',
    'keyFingerprint',
  ] as const) {
    const f = fixture()

    expect(await f.approved()).toBe(true)
    f.current[key] = 'other'
    expect(f.use(1)).toBe(false)
  }
  const f = fixture()

  expect(await f.approved()).toBe(true)
  expect(f.trial.consume(f.body(1), f.hash(2))).toBe(false)
  expect(f.trial.consume(f.body(1).replace('list', 'write'), f.hash(1))).toBe(false)
  f.current.grant.scopes.push('blog:read')
  expect(f.use(2)).toBe(false)
})

test('revocation, lock, suspension, app exit or turn end interrupt immediately, including during verification', async () => {
  for (const reason of ['revoked', 'locked', 'suspended', 'signed-out', 'turn-ended']) {
    const f = fixture()

    expect(await f.approved()).toBe(true)
    f.lifetime.abort(reason)
    expect(f.use(1)).toBe(false)
  }
  const f = fixture()
  const pending = f.approved()

  f.lifetime.abort()
  expect(await pending).toBe(false)
  expect(f.use(1)).toBe(false)
})
