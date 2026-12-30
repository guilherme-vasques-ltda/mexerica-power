import assert from 'node:assert/strict'

import { test } from 'node:test'

import { sharedBotCapabilities } from './bot-capabilities.ts'

test('features asking together share one read, for a few seconds and within one account', async () => {
  let at = 0
  let asked = 0
  const ask = () => Promise.resolve(++asked)
  const read = (account: AbortSignal) => sharedBotCapabilities(account, ask, () => at)
  const one = new AbortController().signal

  assert.deepEqual(await Promise.all([read(one), read(one), read(one)]), [1, 1, 1])
  at = 4_999
  assert.equal(await read(one), 1)
  at = 5_000
  assert.equal(await read(one), 2)
  assert.equal(await read(new AbortController().signal), 3)
})

test('a failed read is asked again', async () => {
  const account = new AbortController().signal

  await assert.rejects(sharedBotCapabilities(account, () => Promise.reject(new Error('offline'))))
  assert.equal(await sharedBotCapabilities(account, () => Promise.resolve('back')), 'back')
})
