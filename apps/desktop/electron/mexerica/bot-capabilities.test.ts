import assert from 'node:assert/strict'

import { test } from 'node:test'

import { sharedBotCapabilities } from './bot-capabilities.ts'

test('features asking together share one read, within one account', async () => {
  let asked = 0
  const ask = () => Promise.resolve(++asked)
  const one = new AbortController().signal
  const read = (account = one) => sharedBotCapabilities(account, ask)

  assert.deepEqual(await Promise.all([read(), read(), read()]), [1, 1, 1])
  assert.deepEqual(await Promise.all([read(), read(new AbortController().signal)]), [2, 3])
})

test('a failed read is asked again', async () => {
  const account = new AbortController().signal

  await assert.rejects(sharedBotCapabilities(account, () => Promise.reject(new Error('offline'))))
  assert.equal(await sharedBotCapabilities(account, () => Promise.resolve('back')), 'back')
})
