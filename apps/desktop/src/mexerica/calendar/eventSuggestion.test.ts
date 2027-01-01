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
    'Reunião sexta a domingo das 14h às 15h',
    'Reunião sexta até domingo das 14h às 15h',
    'Reunião sexta e sábado das 14h às 15h',
    'Revisão sexta',
    'Revisão sexta 15h',
  ])
    assert.equal(read(text), null, text)
})

test('a written date keeps the day it names, in this year or the next', () => {
  const day = (text: string) => read(text)?.startDate

  assert.equal(day('Revisão 31/12 das 21h às 22h'), '2026-12-31')
  assert.equal(day('Revisão 15/01 das 14h às 15h'), '2027-01-15')
  assert.equal(day('Revisão dia 1 de março das 14h às 15h'), '2027-03-01')
  assert.equal(day('Revisão em 29/02/2028 das 14h às 15h'), '2028-02-29')
  assert.equal(read('Revisão 3 no dia 15/01 das 14h às 15h')?.title, 'Revisão 3')
  for (const text of [
    'Revisão 29/02 das 14h às 15h',
    'Revisão 31/04/2027 das 14h às 15h',
    'Revisão 15/01 ou 16/01 das 14h às 15h',
    'Conferir 10/12 itens 15/01 das 14h às 15h',
    'Revisão dia 15 das 14h às 15h',
    'Conferir 10/12 itens amanhã das 14h às 15h',
    '15/01 das 14h às 15h',
  ])
    assert.equal(read(text), null, text)
})
test('the half of the day goes with both hours, and is never left in the title', () => {
  const hours = (text: string) => {
    const found = read(text)

    return found && [found.title, found.startTime, found.endTime]
  }

  assert.deepEqual(hours('Jantar amanhã das 7h às 9h da noite'), ['Jantar', '19:00', '21:00'])
  assert.deepEqual(hours('Jantar 15/01 das 7 às 9h30 da noite'), ['Jantar', '19:00', '21:30'])
  assert.deepEqual(hours('Reunião amanhã das 2h às 4h da tarde'), ['Reunião', '14:00', '16:00'])
  assert.deepEqual(hours('Reunião amanhã das 9h às 11h da manhã'), ['Reunião', '09:00', '11:00'])
  assert.deepEqual(hours('Jantar amanhã das 19h às 21h da noite'), ['Jantar', '19:00', '21:00'])
  assert.deepEqual(hours('Festa da noite amanhã das 19h às 21h'), [
    'Festa da noite',
    '19:00',
    '21:00',
  ])
  assert.deepEqual(hours('Festa amanhã das 0h às 2h da madrugada'), ['Festa', '00:00', '02:00'])
  for (const text of [
    'Festa da noite amanhã das 7h às 9h',
    'Jantar amanhã à noite das 7h às 9h',
    'Jantar amanhã das 7h às 9h pm',
    'Reunião amanhã das 11h às 2h da tarde',
    'Festa amanhã das 10h às 12h da noite',
  ])
    assert.equal(read(text), null, text)
})
test('the range may come first, sit in the middle, or leave out the first unit', () => {
  const january = { startDate: '2027-01-01', endDate: '2027-01-01' }

  assert.deepEqual(read('Das 14h às 15h30 revisão amanhã'), {
    title: 'revisão',
    ...january,
    startTime: '14:00',
    endTime: '15:30',
  })
  assert.deepEqual(read('Reunião com Ana amanhã das 9 às 10h no escritório'), {
    title: 'Reunião com Ana no escritório',
    ...january,
    startTime: '09:00',
    endTime: '10:00',
  })
  assert.equal(read('Revisão das 14h às 15h na sexta')?.startDate, '2027-01-01')
  assert.equal(read('Turno amanhã de 22h às 6h'), null)
  assert.equal(read('Vender amanhã de 3 a 5 caixas'), null)
})
