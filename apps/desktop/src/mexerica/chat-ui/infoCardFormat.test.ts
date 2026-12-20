import assert from 'node:assert/strict'
import { test } from 'node:test'

import { deltaTone, formatAsOf, formatStatValue } from './infoCardFormat.ts'

test("numbers follow the app's language; text stays as written", () => {
  assert.equal(formatStatValue(1240, 'pt-BR'), '1.240')
  assert.equal(formatStatValue(1240.5, 'en'), '1,240.5')
  assert.equal(formatStatValue('R$ 3,2 mi', 'en'), 'R$ 3,2 mi')
})

test("dates follow the app's language, and a date-only value keeps its day", () => {
  assert.equal(formatAsOf('2026-12-01', 'en'), 'Dec 1, 2026')
  assert.equal(formatAsOf('2026-12-01', 'pt-BR'), '1 de dez. de 2026')
  assert.equal(formatAsOf('not a date', 'en'), 'not a date')
})

test('a rise or a fall is good or bad by what the Bot said is good', () => {
  assert.equal(deltaTone({ value: '12%', direction: 'up', good: 'up' }), 'good')
  assert.equal(deltaTone({ value: '12%', direction: 'down', good: 'up' }), 'bad')
  assert.equal(deltaTone({ value: '3 min', direction: 'down', good: 'down' }), 'good')
  assert.equal(deltaTone({ value: '0', direction: 'flat', good: 'up' }), 'neutral')
  assert.equal(deltaTone({ value: '5%', direction: 'up' }), 'neutral')
})
