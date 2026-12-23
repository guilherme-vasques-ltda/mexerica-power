import assert from 'node:assert/strict'
import { test } from 'node:test'

import { AtlasHttpError } from '../agent/http.ts'
import { runPublicBotsAvailable } from './public-bots.ts'

const account = async () => ({ api: 'https://api.test', token: 't', userId: 'u' }) as never
const ask = (callApi: () => Promise<unknown>) =>
  runPublicBotsAvailable({ getAccount: account, callApi: callApi as never })

test('public Bots are offered only when the server announces them as 1', async () => {
  assert.equal(await ask(async () => ({ publicBots: 1 })), true)
  assert.equal(await ask(async () => ({ publicBots: 0 })), false)
  assert.equal(await ask(async () => ({ publicBots: true })), false)
  assert.equal(await ask(async () => ({ turnUndo: 2 })), false)
  assert.equal(await ask(async () => null), false)
})

test('an older server or a failed read offers none', async () => {
  assert.equal(
    await ask(async () => {
      throw new AtlasHttpError('Not found', 404)
    }),
    false,
  )
  assert.equal(
    await ask(async () => {
      throw new Error('offline')
    }),
    false,
  )
})
