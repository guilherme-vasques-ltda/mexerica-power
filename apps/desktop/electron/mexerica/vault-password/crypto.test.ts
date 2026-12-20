import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import {
  KDF_LIMITS,
  deriveKey,
  endorsementMac,
  endorsementMatches,
  newRecoveryKey,
  normalizeSecret,
  openVaultKey,
  sealAad,
  sealVaultKey,
} from './crypto.ts'

import type { SecretKind } from './crypto.ts'

// The server's contract, byte for byte: every app checks the same fictional vectors.
const contract = JSON.parse(
  readFileSync(
    join(
      import.meta.dirname,
      '../../../../backend/src/mexerica/vault-password/client-contract.json',
    ),
    'utf8',
  ),
) as {
  kdf: { limits: typeof KDF_LIMITS }
  vectors: {
    userId: string
    kdf: { name: 'argon2id'; memoryKiB: number; iterations: number; parallelism: number }
    salt: string
    nonce: string
    vaultPrivateKey: string
    vaultPublicKey: string
    password: {
      kind: SecretKind
      secret: string
      normalized: string
      derivedKey: string
      aad: string
      sealed: string
    }
    generated: {
      kind: SecretKind
      secret: string
      normalized: string
      derivedKey: string
      aad: string
      sealed: string
    }
    endorsement: { deviceId: string; devicePublicKey: string; mac: string }
  }
}
const v = contract.vectors

test('the limits are the server’s', () => {
  assert.deepEqual(KDF_LIMITS, contract.kdf.limits)
})

for (const one of [v.password, v.generated]) {
  test(`a ${one.kind} derives, seals and opens as the contract says`, async () => {
    const at = {
      userId: v.userId,
      kind: one.kind,
      kdf: v.kdf,
      salt: v.salt,
      publicKey: v.vaultPublicKey,
    }

    assert.equal(normalizeSecret(one.kind, one.secret), one.normalized)
    const derived = await deriveKey(one.kind, one.secret, Buffer.from(v.salt, 'base64'), v.kdf)

    assert.equal(derived.toString('base64'), one.derivedKey)
    assert.equal(sealAad(at).toString('base64'), one.aad)
    assert.equal(
      sealVaultKey(
        derived,
        Buffer.from(v.vaultPrivateKey, 'base64'),
        at,
        Buffer.from(v.nonce, 'base64'),
      ),
      one.sealed,
    )
    assert.equal(openVaultKey(derived, one.sealed, at)?.toString('base64'), v.vaultPrivateKey)
  })
}

test('without Node’s Argon2 (an Electron build may lack it), the pure JS one derives the same', async () => {
  const derived = await deriveKey(
    'password',
    v.password.secret,
    Buffer.from(v.salt, 'base64'),
    v.kdf,
    null,
  )

  assert.equal(derived.toString('base64'), v.password.derivedKey)
})

test('a wrong password, or a seal moved to other settings or another key, opens nothing', async () => {
  const at = {
    userId: v.userId,
    kind: 'password' as const,
    kdf: v.kdf,
    salt: v.salt,
    publicKey: v.vaultPublicKey,
  }
  const wrong = await deriveKey(
    'password',
    'not the password at all',
    Buffer.from(v.salt, 'base64'),
    v.kdf,
  )
  const right = Buffer.from(v.password.derivedKey, 'base64')

  assert.equal(openVaultKey(wrong, v.password.sealed, at), null)
  assert.equal(
    openVaultKey(right, v.password.sealed, { ...at, userId: '64b5f1c2e4b0a1d2c3e4f5a7' }),
    null,
  )
  assert.equal(
    openVaultKey(right, v.password.sealed, { ...at, kdf: { ...v.kdf, iterations: 4 } }),
    null,
  )
  assert.equal(
    openVaultKey(right, v.password.sealed, { ...at, publicKey: v.endorsement.devicePublicKey }),
    null,
  )
})

test('settings past the limits are never derived with', async () => {
  await assert.rejects(
    deriveKey('password', 'whatever it is', Buffer.alloc(16), {
      ...v.kdf,
      memoryKiB: KDF_LIMITS.maxMemoryKiB * 2,
    }),
  )
  await assert.rejects(
    deriveKey('password', 'whatever it is', Buffer.alloc(16), { ...v.kdf, iterations: 1 }),
  )
})

test('an endorsement is the contract’s, and another device’s key never matches it', () => {
  const key = Buffer.from(v.vaultPrivateKey, 'base64')
  const at = {
    userId: v.userId,
    deviceId: v.endorsement.deviceId,
    devicePublicKey: v.endorsement.devicePublicKey,
  }

  assert.equal(endorsementMac(key, at), v.endorsement.mac)
  assert.equal(endorsementMatches(key, v.endorsement.mac, at), true)
  assert.equal(
    endorsementMatches(key, v.endorsement.mac, { ...at, devicePublicKey: v.vaultPublicKey }),
    false,
  )
})

test('a generated key is 24 characters of the alphabet in groups of four', () => {
  const key = newRecoveryKey()

  assert.match(key, /^[A-Z2-7]{4}(-[A-Z2-7]{4}){5}$/)
  assert.equal(normalizeSecret('generated', key.toLowerCase()).length, 24)
})
