import assert from 'node:assert/strict'
import { test } from 'node:test'

import { inView, sortCards } from './browse-card.ts'

const card = (name: string, connected = false, shared = false) => ({
  key: name,
  name,
  connected,
  shared,
  node: null,
})
const names = (cards: { name: string }[]) => cards.map(({ name }) => name)

test('cards keep their order, sort by name, or put the connected ones first in their order', () => {
  const cards = [card('Slack'), card('Asana', true), card('Discord'), card('Zoom', true)]

  assert.deepEqual(names(sortCards(cards, 'default')), ['Slack', 'Asana', 'Discord', 'Zoom'])
  assert.deepEqual(names(sortCards(cards, 'name')), ['Asana', 'Discord', 'Slack', 'Zoom'])
  assert.deepEqual(names(sortCards(cards, 'connected')), ['Asana', 'Zoom', 'Slack', 'Discord'])
  assert.deepEqual(names(cards), ['Slack', 'Asana', 'Discord', 'Zoom'], 'the list is not changed')
})

test('cards that cannot connect yet come after the rest, except by name', () => {
  const cards = [{ ...card('Conty'), waiting: true }, card('Slack'), card('Asana', true)]

  assert.deepEqual(names(sortCards(cards, 'default')), ['Slack', 'Asana', 'Conty'])
  assert.deepEqual(names(sortCards(cards, 'connected')), ['Asana', 'Slack', 'Conty'])
  assert.deepEqual(names(sortCards(cards, 'name')), ['Asana', 'Conty', 'Slack'])
})

test('the tabs keep every card, the connected ones, or the shared ones', () => {
  const cards = [card('Slack'), card('Asana', true), card('Zoom', true, true)]

  assert.deepEqual(names(cards.filter((c) => inView(c, 'all'))), ['Slack', 'Asana', 'Zoom'])
  assert.deepEqual(names(cards.filter((c) => inView(c, 'connected'))), ['Asana', 'Zoom'])
  assert.deepEqual(names(cards.filter((c) => inView(c, 'shared'))), ['Zoom'])
})
