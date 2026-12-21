// The master key's rotation moves an account's key onto the new key, where the account still
// opens it: the store and rewrap.ts name the same sealer and field.
import { createCipheriv, randomBytes } from 'node:crypto'

import { afterEach, expect, test } from 'bun:test'

import { planRewrap } from '@/lib/byos/rewrap'
import { sealers } from '@/lib/byos/secrets'

import { BOX_ACCOUNT_SEALED } from './store'

import type { EncryptedSecret } from '@/lib/byos/secrets'

const OLD = 'bb'.repeat(32)
const saved = {
  key: process.env.LINODE_BYOK_ENCRYPTION_KEY,
  previous: process.env.LINODE_BYOK_ENCRYPTION_KEY_PREVIOUS,
}

function sealWith(hexKey: string, plaintext: string): EncryptedSecret {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(hexKey, 'hex'), iv)
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])

  return {
    v: 1,
    alg: 'A256GCM',
    keyId: 'default',
    iv: iv.toString('base64'),
    authTag: cipher.getAuthTag().toString('base64'),
    ciphertext: ciphertext.toString('base64'),
  }
}

const restore = (name: string, value: string | undefined) => {
  if (value === undefined) delete process.env[name]
  else process.env[name] = value
}

afterEach(() => {
  restore('LINODE_BYOK_ENCRYPTION_KEY', saved.key)
  restore('LINODE_BYOK_ENCRYPTION_KEY_PREVIOUS', saved.previous)
})

test('an account key sealed with the previous master key moves to the current one', () => {
  process.env.LINODE_BYOK_ENCRYPTION_KEY = 'aa'.repeat(32)
  process.env.LINODE_BYOK_ENCRYPTION_KEY_PREVIOUS = OLD
  const payload = JSON.stringify({ id: 'acc1', teamId: 't1', provider: 'agent', value: 'k' })
  const row = {
    _id: 'acc1',
    teamId: 't1',
    provider: 'agent',
    label: 'Team',
    secret: sealWith(OLD, payload),
  }
  const fields: readonly string[] = BOX_ACCOUNT_SEALED.fields
  const { counts, updates } = planRewrap(row, (field) =>
    fields.includes(field) ? BOX_ACCOUNT_SEALED.sealer : undefined,
  )

  expect(counts).toEqual({ current: 0, rewrapped: 0, failed: 0, unmapped: 0, raced: 0 })
  expect(updates.map((update) => update.path)).toEqual(['secret'])
  delete process.env.LINODE_BYOK_ENCRYPTION_KEY_PREVIOUS
  expect(sealers.instabox.open(updates[0]!.to)).toBe(payload)
  expect(() => sealers.instabox.open(row.secret)).toThrow()
})
