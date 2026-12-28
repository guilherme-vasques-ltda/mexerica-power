import {
  argon2Sync,
  createCipheriv,
  createHmac,
  createPrivateKey,
  createPublicKey,
  hkdfSync,
} from 'node:crypto'

import { afterEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'

import contract from './client-contract.json'
import { KDF_LIMITS, vaultPasswordRoutes } from './routes'
import { passwordView } from './store'

import type { AuthVariables } from '@/middleware/auth'

type Caller = {
  sessionId?: string
  agentRun?: boolean
  cliToken?: { kind: string; botSessionId?: string }
}

function app(caller: Caller) {
  const root = new Hono<{ Variables: AuthVariables }>()

  root.onError(errorHandler)
  root.use('*', async (c, next) => {
    c.set('userId', '64b5f1c2e4b0a1d2c3e4f5a6')
    if (caller.sessionId) c.set('sessionId', caller.sessionId)
    if (caller.agentRun) c.set('agentRun', true)
    if (caller.cliToken) c.set('cliToken', caller.cliToken as never)
    await next()
  })
  root.route(
    '/password',
    vaultPasswordRoutes(async (_c, next) => next()),
  )

  return root
}

const json = (body: unknown) => ({
  method: 'PUT',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
})

afterEach(() => {
  delete process.env.MEXERICA_VAULT_PASSWORD
})

describe('who reaches the Vault password', () => {
  test('a Bot, a task or an agent token never does', async () => {
    for (const caller of [
      { sessionId: 's', agentRun: true },
      { cliToken: { kind: 'agent' } },
      { cliToken: { kind: 'personal', botSessionId: 'b' } },
      {},
    ]) {
      const res = await app(caller).request('/password/challenge', {
        ...json({ deviceId: '0a1b2c3d-4e5f-4a6b-8c7d-8e9f00112233' }),
        method: 'POST',
      })

      expect(res.status).toBe(403)
    }
  })

  test('a seal with settings weaker than the floor is refused before it is stored', async () => {
    const v = contract.vectors
    const res = await app({ sessionId: 's' }).request(
      '/password',
      json({
        kind: 'password',
        kdf: { ...v.kdf, memoryKiB: KDF_LIMITS.minMemoryKiB - 1 },
        salt: v.salt,
        publicKey: v.vaultPublicKey,
        sealed: v.password.sealed,
        previous: null,
        endorsements: [{ deviceId: v.endorsement.deviceId, mac: v.endorsement.mac }],
      }),
    )

    expect(res.status).toBe(400)
  })
})

describe('client contract', () => {
  test('the limits the server keeps are the ones the apps read', () => {
    expect(contract.kdf.limits).toEqual(KDF_LIMITS)
    expect(contract.capability).toEqual({ vaultPassword: 1, vaultPasswordWraps: 1 })
  })

  test('the stored password answers in the example shape', () => {
    const example = contract.examples.password.password
    const view = passwordView({
      _id: example.id,
      userId: contract.vectors.userId,
      version: 1,
      kind: 'password',
      kdf: { ...example.kdf, name: 'argon2id' },
      salt: example.salt,
      publicKey: example.publicKey,
      sealed: example.sealed,
      endorsements: example.endorsements,
      createdAt: new Date(example.createdAt),
      updatedAt: new Date(example.updatedAt),
    })

    expect(view).toEqual(example as typeof view)
  })

  const field = (value: string) => {
    const bytes = Buffer.from(value)
    const length = Buffer.alloc(4)

    length.writeUInt32BE(bytes.length)

    return Buffer.concat([length, bytes])
  }

  test('the vectors seal the Vault key as the contract says', () => {
    const v = contract.vectors
    const salt = Buffer.from(v.salt, 'base64')
    const priv = Buffer.from(v.vaultPrivateKey, 'base64')
    const pub = createPublicKey(
      createPrivateKey({
        key: Buffer.concat([Buffer.from('302e020100300506032b656e04220420', 'hex'), priv]),
        format: 'der',
        type: 'pkcs8',
      }),
    )
      .export({ format: 'der', type: 'spki' })
      .subarray(-32)
      .toString('base64')

    expect(pub).toBe(v.vaultPublicKey)
    for (const one of [v.password, v.generated]) {
      const normalized =
        one.kind === 'password'
          ? one.secret.normalize('NFC')
          : one.secret.toUpperCase().replace(/[^A-Z2-7]/g, '')

      expect(normalized).toBe(one.normalized)
      const derived = argon2Sync('argon2id', {
        message: Buffer.from(normalized, 'utf8'),
        nonce: salt,
        parallelism: v.kdf.parallelism,
        tagLength: 32,
        memory: v.kdf.memoryKiB,
        passes: v.kdf.iterations,
      })

      expect(derived.toString('base64')).toBe(one.derivedKey)
      const settings = `argon2id:m=${String(v.kdf.memoryKiB)},t=${String(v.kdf.iterations)},p=${String(v.kdf.parallelism)}`
      const aad = Buffer.concat([
        field('mexerica-vault-password-v1'),
        field(v.userId),
        field(one.kind),
        field(settings),
        field(v.salt),
        field(v.vaultPublicKey),
      ])

      expect(aad.toString('base64')).toBe(one.aad)
      const nonce = Buffer.from(v.nonce, 'base64')
      const cipher = createCipheriv('aes-256-gcm', derived, nonce)

      cipher.setAAD(aad)
      const sealed = Buffer.concat([
        nonce,
        cipher.update(priv),
        cipher.final(),
        cipher.getAuthTag(),
      ])

      expect(sealed.toString('base64')).toBe(one.sealed)
    }
    const key = Buffer.from(
      hkdfSync('sha256', priv, Buffer.alloc(0), 'mexerica-vault-endorse-v1', 32),
    )
    const mac = createHmac('sha256', key)
      .update(
        Buffer.concat([
          field('mexerica-vault-endorse-v1'),
          field(v.userId),
          field(v.endorsement.deviceId),
          field(v.endorsement.devicePublicKey),
        ]),
      )
      .digest('base64')

    expect(key.toString('base64')).toBe(v.endorsement.endorseKey)
    expect(mac).toBe(v.endorsement.mac)
  })
})
