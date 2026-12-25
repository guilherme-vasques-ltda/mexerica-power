import assert from 'node:assert/strict'

import { test } from 'node:test'

import {
  allBots,
  parseBotAccess,
  parseBotsToConfirm,
  pickedBots,
} from '../../../shared/mexerica/bot-access.ts'
import { parseCatalogCapabilities } from './contract.ts'

test('only a server that announces the choice of Bots gets it', () => {
  const server = { composioCatalog: true, composioConnections: true }

  assert.equal(parseCatalogCapabilities(server).botAccess, undefined)
  assert.equal(parseCatalogCapabilities({ ...server, composioBotAccess: 1 }).botAccess, true)
  assert.equal(
    parseCatalogCapabilities({ composioCatalog: true, composioBotAccess: 1 }).botAccess,
    undefined,
  )
})

test('a choice always carries its confirmation and names each Bot once', () => {
  const bots = ['a', 'b'].map((sessionId) => ({ sessionId, title: sessionId, madeByOwner: true }))

  assert.deepEqual(allBots({ version: 'v1', bots }, ['b']), {
    mode: 'all',
    botIds: ['a'],
    listVersion: 'v1',
    confirmAllActions: true,
  })
  assert.deepEqual(pickedBots(['a', 'a', 'b']), {
    mode: 'selected',
    botIds: ['a', 'b'],
    confirmAllActions: true,
  })
})

test('an answer of another shape is refused, never read as access', () => {
  assert.deepEqual(parseBotAccess({ mode: 'all', revision: 2 }), { mode: 'all', revision: 2 })
  for (const value of [null, {}, { mode: 'some', revision: 1 }, { mode: 'all', revision: -1 }])
    assert.throws(() => parseBotAccess(value))
})

test('the Bots to confirm are read whole or refused', () => {
  const list = { version: 'v1', bots: [{ sessionId: 'a', title: 'A', madeByOwner: false }] }

  assert.deepEqual(parseBotsToConfirm(list), list)
  for (const value of [
    null,
    {},
    { ...list, version: '' },
    { ...list, bots: [{ sessionId: 'a', title: 'A' }] },
  ])
    assert.throws(() => parseBotsToConfirm(value))
})
