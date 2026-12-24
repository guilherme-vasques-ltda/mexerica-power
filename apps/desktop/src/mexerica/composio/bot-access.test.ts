import assert from 'node:assert/strict'

import { test } from 'node:test'

import { botAccessChoice, parseBotAccess, parseBotsToConfirm } from './bot-access.ts'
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
  assert.deepEqual(botAccessChoice('all', ['a']), { mode: 'all', confirmAllActions: true })
  assert.deepEqual(botAccessChoice('selected', ['a', 'a', 'b']), {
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
  assert.deepEqual(parseBotsToConfirm({ botIds: ['a'] }), ['a'])
  for (const value of [null, {}, { botIds: 'a' }, { botIds: [1] }])
    assert.throws(() => parseBotsToConfirm(value))
})
