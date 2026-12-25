import assert from 'node:assert/strict'
import { test } from 'node:test'

import { cardsOnTab, originText, platformCards, refusalText, statusText } from './model.ts'

import type { CatalogPlugin } from '../../../../shared/mexerica/plugin-catalog.ts'

const plugin = (over: Partial<CatalogPlugin>): CatalogPlugin => ({
  id: 'mexerica.gmail',
  name: 'Gmail',
  description: 'Gives a bot access to the Gmail accounts its owner allows.',
  version: '1.0.0',
  origin: 'builtin',
  kind: ['connector'],
  state: 'available',
  ...over,
})

test('delegation and WhatsApp keep their own tile: no second card for them', () => {
  const cards = platformCards([
    plugin({ id: 'mexerica.capy', name: 'Capy', kind: ['delegation'] }),
    plugin({ id: 'mexerica.whatsapp', name: 'WhatsApp', kind: ['channel'] }),
    plugin({}),
  ])

  assert.deepEqual(
    cards.map((card) => card.name),
    ['Gmail'],
  )
  assert.equal(cards[0]!.flow, 'connectors')
})

test('E-mail is its own card, in the app’s words, apart from Gmail', () => {
  const cards = platformCards([
    plugin({}),
    plugin({ id: 'mexerica.mail', name: 'E-mail', description: '', kind: ['page'] }),
  ])

  assert.deepEqual(
    cards.map((card) => [card.name, card.flow]),
    [
      ['Gmail', 'connectors'],
      ['Email', 'mail'],
    ],
  )
  assert.match(cards[1]!.description, /Read and answer your email/)
})

test('one card per identity, even when the server repeats one', () => {
  const cards = platformCards([plugin({}), plugin({ name: 'Gmail again' })])

  assert.equal(cards.length, 1)
  assert.equal(cards[0]!.name, 'Gmail')
})

test('server states become active, turned off and unavailable, each on its own tab', () => {
  const cards = platformCards([
    plugin({ id: 'acme.a', name: 'A', state: 'available' }),
    plugin({ id: 'acme.b', name: 'B', state: 'unavailable' }),
    plugin({ id: 'acme.c', name: 'C', state: 'error' }),
  ])

  assert.deepEqual(
    cards.map((card) => statusText(card.status)),
    ['Active', 'Turned off', 'Unavailable'],
  )
  assert.deepEqual(
    cardsOnTab(cards, 'installed').map((card) => card.name),
    ['A'],
  )
  assert.deepEqual(
    cardsOnTab(cards, 'available').map((card) => card.name),
    ['B', 'C', 'A'],
  )
  assert.deepEqual(cardsOnTab(cards, 'updates'), [])
})

test('no internal name, id or part is ever shown', () => {
  const cards = platformCards([
    plugin({ id: 'mexerica.gmail' }),
    plugin({
      id: 'acme.x',
      name: 'mexerica.acme runtime',
      description: 'Runs on the Mexerica Engine via mcp__x',
    }),
  ])
  const shown = JSON.stringify(cards.map(({ name, description }) => [name, description]))

  assert.doesNotMatch(shown, /mexerica\.|nuphos|mcp__|engine|runtime/iu)
  assert.equal(cards[1]!.name, 'Mexerica Plugins')
  assert.equal(cards[1]!.description, '')
})

test('refusal codes map to plain sentences, never the raw code', () => {
  for (const code of [
    'plugin_suspended',
    'team_not_approved',
    'holder_not_granted',
    'bot_not_granted',
    'channel_not_granted',
    'server_denied',
    'legacy_denied',
    'overlay_denied',
    'not_declared',
    'plugin_permission_denied',
    undefined,
    'something_new',
  ]) {
    const text = refusalText(code)

    assert.ok(text.length > 10)
    assert.doesNotMatch(text, /_|mexerica\.|mcp__/u)
  }
  assert.notEqual(refusalText('plugin_suspended'), refusalText('server_denied'))
  assert.equal(refusalText('something_new'), refusalText(undefined))
})

test('origin is a plain word', () => {
  assert.equal(originText('builtin'), 'Comes with the app')
  assert.equal(originText('installed'), 'Third-party')
  assert.equal(originText('remote'), 'Third-party')
})
