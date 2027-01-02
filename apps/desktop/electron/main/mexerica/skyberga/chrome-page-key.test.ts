import assert from 'node:assert/strict'
import test from 'node:test'

import { pageVerifier, signPageMessage } from '../../../../chrome-extension/mexerica/page-wire.ts'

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
  const scope = {
    installation: 'profile',
    request: 'request',
    kind: 'command',
    tabId: 12,
    documentId: 'same-page',
  } as const
  const message = { ...scope, data: null, commandId: 'step', sequence: 1, expires: 1000 }

  assert.ok(recovered)
  assert.deepEqual(
    await pageVerifier(
      recovered.publicKey,
      scope,
      () => 1,
    )(await signPageMessage(a.privateKey, message)),
    message,
  )
  saved = 'not-readable'
  assert.equal(await keys('account', true), null)
  assert.equal(writes, 1)
})
