import assert from 'node:assert/strict'
import { test } from 'node:test'

import { eventSuggestion } from './eventSuggestion.ts'

const now = new Date('2026-12-31T23:40:00Z')
const read = (text: string) => eventSuggestion(text, now, 'pt-BR', 'America/Sao_Paulo')

test('a new event can use an explicit interval across the end of a year', () => {
  assert.deepEqual(read('Revisão sexta das 14h às 15h'), {
    title: 'Revisão',
    startDate: '2027-01-01',
    endDate: '2027-01-01',
    startTime: '14:00',
    endTime: '15:00',
  })
  assert.equal(read('Falar com Ana amanhã das 8h30 às 10:15')?.title, 'Falar com Ana')
  assert.equal(
    eventSuggestion('Revisão amanhã das 14h às 15h', now, 'pt-PT', 'Asia/Tokyo')?.startDate,
    '2027-01-02',
  )
})
test('no guess for ambiguous places, duration, recurrence or invalid ranges', () => {
  for (const text of [
    'Sexta Avenida das 14h às 15h',
    'Revisão das 14h às 15h',
    'Revisão sexta das 14h às 14h',
    'Revisão sexta das 14h às 25h',
    'Revisão sexta das 14h às 19:60',
    'Revisão sexta das 14h às 11h',
    'Aula toda sexta das 14h às 15h',
    'Revisão sexta',
    'Revisão sexta 15h',
  ])
    assert.equal(read(text), null, text)
})
