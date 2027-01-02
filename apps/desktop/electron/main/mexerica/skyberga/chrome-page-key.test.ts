import assert from 'node:assert/strict'
import { webcrypto } from 'node:crypto'
import test from 'node:test'

import { chromePageKeys } from './chrome-page-key.ts'

test('a paired desktop identity is read back, not regenerated', async () => {
  let saved: string | null = null
  let writes = 0
  const secure = {
    get: async () => saved,
    set: async (_account: string, value: string) => {
      writes++
      saved = value
    },
    delete: async () => {
      saved = null
    },
  }
  const keys = chromePageKeys(secure)

  assert.equal(await keys('account'), null)
  const [a, b] = await Promise.all([keys('account', true), keys('account', true)])

  assert.ok(a && b)
  assert.equal(writes, 1)
  assert.equal(a, b)
  assert.equal(a.privateKey.extractable, false)
  const recovered = await chromePageKeys(secure)('account')
  const signing = { name: 'ECDSA', hash: 'SHA-256' }
  const bytes = new TextEncoder().encode('test message')

  assert.ok(recovered)
  const signed = await webcrypto.subtle.sign(signing, a.privateKey, bytes)

  assert.equal(await webcrypto.subtle.verify(signing, recovered.publicKey, signed, bytes), true)
  saved = 'not-readable'
  assert.equal(await keys('account', true), null)
  assert.equal(writes, 1)
})
